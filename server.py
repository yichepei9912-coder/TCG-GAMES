import asyncio
import json
import logging
from aiohttp import web
import aiohttp
import math
import copy
import os
import random
import time
import uuid

DB_FILE = 'users.json'
BANNED_IPS_FILE = 'banned_ips.json'

def load_banned_ips():
    if os.path.exists(BANNED_IPS_FILE):
        try:
            with open(BANNED_IPS_FILE, 'r') as f:
                return set(json.load(f))
        except: pass
    return set()

def save_banned_ips(ips):
    try:
        with open(BANNED_IPS_FILE, 'w') as f:
            json.dump(list(ips), f)
    except: pass

banned_ips = load_banned_ips()
user_ips = {} # username -> IP

def load_users():
    if os.path.exists(DB_FILE):
        try:
            with open(DB_FILE, 'r') as f:
                data = json.load(f)
                # clear sockets
                for k in data:
                    data[k]['socket'] = None
                return data
        except Exception as e:
            print(f"Error loading {DB_FILE}: {e}")
    return {}

def save_users():
    try:
        # Avoid saving non-serializable socket objects
        safe_users = {}
        for k, v in users.items():
            safe_user = dict(v)
            if 'socket' in safe_user:
                del safe_user['socket']
            safe_users[k] = safe_user
            
        with open(DB_FILE, 'w') as f:
            json.dump(safe_users, f, indent=4)
    except Exception as e:
        print(f"Error saving {DB_FILE}: {e}")

# Server state
users = load_users() # username -> { socket, inventory, deck, decks, active_deck_idx, password, potions, rolls, strikes, ban_until, is_banned }

# =========================================================================
# 🎰 SERVER-SIDE GACHA LOGIC 🎰
# =========================================================================
RARITIES = {
    'Common': 50,
    'Rare': 30,
    'Epic': 14.45,
    'Legendary': 5,
    'Mystic': 0.5,
    'GodLevel': 0.05
}

RARITY_MULTIPLIERS = {
    'Common': {'mult': 1},
    'Rare': {'mult': 3},
    'Epic': {'mult': 8},
    'Legendary': {'mult': 25},
    'Mystic': {'mult': 100},
    'GodLevel': {'mult': 500}
}

CARD_DB = {
    'Weapon': {
        'prefixes': ['Flaming', 'Cursed', 'Ancient', 'Gleaming', 'Shattered', 'Ethereal', 'Demonic', 'Holy', 'Forgotten', 'Blessed', 'Rusted', 'Shadow', 'Abyssal', 'Radiant', 'Vampiric', 'Frozen', 'Corrupted', 'Godly', 'Infernal', 'Venomous'],
        'suffixes': ['Sword of Doom', 'Axe of the Void', 'Dagger of Shadows', 'Staff of Wisdom', 'Hammer of the Gods', 'Blade of Agony', 'Claymore of Heroes', 'Rapier of Time', 'Mace of Justice', 'Bow of the Heavens'],
        'images': ['assets/weapon_1.png', 'assets/weapon_2.png'],
        'abilities': [
            (lambda m: f"Lifesteal: Restores {math.floor(5 * m)} HP per attack."),
            (lambda m: f"Armor Pierce: Deals {math.floor(10 * m)} bonus True Damage."),
            (lambda m: f"Double Strike: {min(100, math.floor(5 * m))}% chance to attack twice.")
        ]
    },
    'Spell': {
        'prefixes': ['Arcane', 'Forbidden', 'Divine', 'Corrupted', 'Astral', 'Blood', 'Cosmic', 'Necrotic', 'Elemental', 'Void'],
        'suffixes': ['Blast', 'Vortex', 'Hex', 'Nova', 'Curse', 'Blessing', 'Storm', 'Wave', 'Surge', 'Rift'],
        'images': ['assets/spell_1.png', 'assets/spell_2.png'],
        'abilities': [
            (lambda m: f"Splash Damage: Deals {math.floor(15 * m)} damage to all nearby targets."),
            (lambda m: f"Mana Burn: Destroys {math.floor(20 * m)} enemy energy."),
            (lambda m: f"Silence: Disables enemy for {0.5 + (0.1 * m):.1f} seconds.")
        ]
    },
    'Animal': {
        'prefixes': ['Fierce', 'Armored', 'Dire', 'Spectral', 'Mutant', 'Celestial', 'Feral', 'Rabid', 'Giant', 'Alpha'],
        'suffixes': ['Wolf', 'Bear', 'Dragon', 'Griffin', 'Serpent', 'Beast', 'Tiger', 'Lion', 'Rhino', 'Eagle'],
        'images': ['assets/animal_1.png'],
        'abilities': [
            (lambda m: f"Frenzy: Gains +{math.floor(4 * m)} Attack on every hit."),
            (lambda m: f"Thick Hide: Ignores the first {math.floor(15 * m)} damage taken."),
            (lambda m: f"Intimidate: Lowers enemy attack by {math.floor(5 * m)}.")
        ]
    },
    'Player': {
        'prefixes': ['Rogue', 'Paladin', 'Mage', 'Warrior', 'Assassin', 'Necromancer', 'Berserker', 'Cleric', 'Ranger', 'Summoner'],
        'suffixes': ['of the North', 'of the Ashen Hand', 'the Undying', 'the Swift', 'the Honorable', 'the Betrayer', 'the Unseen'],
        'images': ['assets/player_1.png'],
        'abilities': [
            (lambda m: f"Leadership: Boosts allies ATK by {math.floor(10 * m)}."),
            (lambda m: f"Parry: {min(95, math.floor(4 * m))}% chance to negate all incoming damage."),
            (lambda m: f"Assassinate: {min(50, math.floor(2 * m))}% chance to land an instant-kill blow.")
        ]
    },
    'God': {
        'prefixes': ['The Eternal', 'The Omniscient', 'The Celestial', 'The Infinite', 'The Primordial'],
        'suffixes': ['Creator', 'Destroyer', 'Observer', 'Weaver', 'Architect'],
        'images': ['assets/spell_1.png', 'assets/spell_2.png'],
        'abilities': [
            (lambda m: f"Omnipotence: Reality warps. Gains +{math.floor(100 * m)} to all base stats."),
            (lambda m: f"Cosmic Smite: Obliterates enemies for {math.floor(500 * m)} raw damage.")
        ]
    },
    'Artifact': {
        'prefixes': ['The Infinity', 'The Cursed', 'The World', 'The Reality', 'The Temporal'],
        'suffixes': ['Gem', 'Prism', 'Eye', 'Engine', 'Core'],
        'images': ['assets/spell_1.png', 'assets/spell_2.png'],
        'abilities': [
            (lambda m: f"Time Stop: Freezes enemy for {math.floor(1.5 * m)} turns."),
            (lambda m: f"Reality Fracture: Bypasses {min(100, math.floor(10 * m))}% of enemy defenses.")
        ]
    }
}

def determine_rarity(username, luck_active=False):
    if username == "Admin":
        roll = random.random() * 100
        if roll < 15: return 'GodLevel'
        if roll < 45: return 'Mystic'
        if roll < 85: return 'Legendary'
        return 'Epic'
    
    if luck_active:
        roll = random.random() * 100
        if roll < 2: return 'GodLevel'   # Toned down (was 5)
        if roll < 8: return 'Mystic'     # Toned down (was 15)
        if roll < 25: return 'Legendary' # Toned down (was 35)
        if roll < 60: return 'Epic'      # Toned down (was 75)
        return 'Rare'

    roll = random.random() * 100
    acc = 0
    for r, chance in RARITIES.items():
        acc += chance
        if roll <= acc:
            return r
    return 'Common'

def generate_procedural_card(rarity, override_type=None):
    types = list(CARD_DB.keys())
    if rarity in ['Common', 'Rare', 'AdminLevel']:
        types = [t for t in types if t not in ['God', 'Artifact']]
    
    ctype = override_type if override_type else random.choice(types)
    db = CARD_DB[ctype]
    
    name = f"{random.choice(db['prefixes'])} {random.choice(db['suffixes'])}"
    image = random.choice(db['images'])
    
    base_atk = random.randint(10, 50)
    base_hp = random.randint(50, 150)
    
    # TONED DOWN MULTIPLIERS (was much higher)
    MULTIPLIERS = {
        'Common': 1.0,
        'Rare': 2.0,
        'Epic': 4.5,
        'Legendary': 12.0,
        'Mystic': 35.0,
        'GodLevel': 120.0,
        'AdminLevel': 99999.0
    }
    mult = MULTIPLIERS.get(rarity, 1.0)
    
    mana_scales = {
        'Common': [1, 2], 'Rare': [2, 3], 'Epic': [4, 5], 
        'Legendary': [6, 7], 'Mystic': [8, 9], 'GodLevel': [10, 10], 'AdminLevel': [1, 1]
    }
    
    if ctype == 'God':
        base_atk *= 2.5 # was 3
        base_hp *= 2.5 # was 3
    elif ctype == 'Artifact':
        base_atk *= 1.8 # was 2
        base_hp *= 1.8 # was 2
        
    ability_fn = random.choice(db['abilities'])
    ability = ability_fn(mult)
    
    active_templates = [
        (lambda m: f"Power Strike: Deal {math.floor(15 * m)} damage directly."), # was 20
        (lambda m: f"Heal: Restore {math.floor(20 * m)} HP."), # was 25
        (lambda m: f"Shield: Gain {math.floor(12 * m)} Armor.") # was 15
    ]
    active_fn = random.choice(active_templates)
    active_ability = active_fn(mult)
    
    bounds = mana_scales.get(rarity, [1, 1])
    mana_cost = random.randint(bounds[0], bounds[1])
    active_mana_cost = max(1, math.floor(mana_cost / 2))
    
    return {
        "id": str(uuid.uuid4())[:8],
        "name": name,
        "type": ctype,
        "rarity": rarity,
        "image": image,
        "ability": ability,
        "active": active_ability,
        "manaCost": mana_cost,
        "activeCost": active_mana_cost,
        "attack": math.floor(base_atk * mult),
        "hp": math.floor(base_hp * mult),
        "maxHp": math.floor(base_hp * mult)
    }

async def websocket_handler(request):
    global banned_ips
    client_ip = request.remote
    if client_ip in banned_ips:
        return web.Response(status=403, text="YOUR IP IS PERMANENTLY BANNED.")

    websocket = web.WebSocketResponse(heartbeat=10.0)
    await websocket.prepare(request)

    
    username = None
    try:
        async for msg in websocket:
            if msg.type == aiohttp.WSMsgType.TEXT:
                message = msg.data
                data = json.loads(message)
                action = data.get("action")
                
                if action == "register":
                    requested = data.get("username")
                    password = data.get("password")
                    
                    if not requested or not password:
                        await websocket.send_str(json.dumps({"type": "error", "message": "Username and password required."}))
                        continue
                        
                    if requested == "Admin":
                        if password != "ADMIN_SECURE_PASS":
                            await websocket.send_str(json.dumps({"type": "error", "message": "Invalid Admin password!"}))
                            continue
                    
                    if requested == "PlayTester":
                        if password != "PLAYTEST_PASS":
                            await websocket.send_str(json.dumps({"type": "error", "message": "Invalid PlayTester password!"}))
                            continue

                    if requested in users:
                        user = users[requested]
                        # Check Ban Status (Admins/PlayTesters are immune to auto-bans/suspensions)
                        is_staff = requested in ["Admin", "PlayTester"]
                        
                        if user.get("is_banned") and not is_staff:
                             await websocket.send_str(json.dumps({"type": "error", "message": "YOUR ACCOUNT HAS BEEN PERMANENTLY BANNED."}))
                             continue
                        if user.get("ban_until", 0) > time.time() and not is_staff:
                             remaining = int(user["ban_until"] - time.time())
                             await websocket.send_str(json.dumps({"type": "error", "message": f"YOUR ACCOUNT IS TEMPORARILY SUSPENDED. TRY AGAIN IN {remaining} SECONDS."}))
                             continue

                        # User exists! This is a reconnect. Verify password.
                        if user.get("password") != password:
                           await websocket.send_str(json.dumps({"type": "error", "message": "Invalid password!"}))
                           continue
                           
                        username = requested
                        users[username]["socket"] = websocket
                        users[username]["last_ip"] = client_ip
                        # Ensure fields exist
                        if "rolls" not in users[username]: users[username]["rolls"] = 10
                        if "decks" not in users[username]: users[username]["decks"] = [users[username].get("deck", [])]
                        if "active_deck_idx" not in users[username]: users[username]["active_deck_idx"] = 0
                        if "deck_names" not in users[username]: users[username]["deck_names"] = [f"Deck {i+1}" for i in range(5)]
                        # Pad decks to 5 slots
                        while len(users[username]["decks"]) < 5: users[username]["decks"].append([])
                        await websocket.send_str(json.dumps({
                            "type": "registered", 
                            "username": username,
                            "password": password,
                            "inventory": users[username].get("inventory", []),
                            "deck": users[username].get("deck", []),
                            "potions": users[username].get("potions", 0),
                            "rolls": users[username].get("rolls", 10),
                            "decks": users[username].get("decks", []),
                            "deck_names": users[username].get("deck_names", [f"Deck {i+1}" for i in range(5)]),
                            "active_deck_idx": users[username].get("active_deck_idx", 0)
                        }))
                        await broadcast_lobby()
                    else:
                        # New user
                        username = requested
                        users[username] = {"socket": websocket, "inventory": [], "deck": [], "decks": [[], [], [], [], []], "deck_names": ["Deck 1", "Deck 2", "Deck 3", "Deck 4", "Deck 5"], "active_deck_idx": 0, "password": password, "potions": 0, "rolls": 10}
                        save_users()
                        await websocket.send_str(json.dumps({
                            "type": "registered", 
                            "username": username,
                            "password": password,
                            "inventory": [],
                            "deck": [],
                            "decks": [[], [], [], [], []],
                            "deck_names": ["Deck 1", "Deck 2", "Deck 3", "Deck 4", "Deck 5"],
                            "active_deck_idx": 0,
                            "potions": 0,
                            "rolls": 10
                        }))
                        await broadcast_lobby()
                        
                elif action == "delete_cards":
                    if username and username in users:
                        mode = data.get("mode") # "single" or "all"
                        card_ids = data.get("ids", [])
                        
                        target_list = users[username].get("inventory", [])
                        if mode == "all":
                            # MASS DELETE: Clear all inventory cards that ARE NOT in any deck
                            # (Actually, the user asked to "delete all cards from inventory not decks")
                            # So we clear the 'inventory' list. 
                            # If a card is in 'deck' or 'decks', it is stored in those separate keys.
                            users[username]["inventory"] = []
                        else:
                            # SINGLE DELETE: Remove specific IDs
                            users[username]["inventory"] = [c for c in target_list if c.get("id") not in card_ids]
                        
                        save_users()
                        # Sync back to user
                        await websocket.send_str(json.dumps({
                            "type": "registered", 
                            "username": username,
                            "password": users[username]["password"],
                            "inventory": users[username].get("inventory", []),
                            "deck": users[username].get("deck", []),
                            "potions": users[username].get("potions", 0),
                            "rolls": users[username].get("rolls", 10),
                            "decks": users[username].get("decks", []),
                            "deck_names": users[username].get("deck_names", [f"Deck {i+1}" for i in range(5)]),
                            "active_deck_idx": users[username].get("active_deck_idx", 0)
                        }))
                        
                elif action == "pull_cards":
                    if username and username in users:
                        user = users[username]
                        if user.get("rolls", 0) > 0:
                            user["rolls"] -= 1
                            # Check for luck potion
                            luck_active = data.get("luck_active", False)
                            pulled = []
                            for _ in range(3):
                                rarity = determine_rarity(username, luck_active)
                                card = generate_procedural_card(rarity)
                                pulled.append(card)
                                user.setdefault("inventory", []).append(card)
                            
                            save_users()
                            await websocket.send_str(json.dumps({
                                "type": "roll_approved",
                                "rolls": user["rolls"],
                                "cards": pulled
                            }))
                        else:
                            await websocket.send_str(json.dumps({"type": "error", "message": "No rolls left!"}))
                        
                elif action == "use_roll":
                    # DEPRECATED/COMPACTED INTO pull_cards
                    pass
                        
                elif action == "save_deck":
                    if username and username in users:
                        deck = data.get("deck", [])
                        slot_idx = int(data.get("slot_idx", 0))
                        deck_name = data.get("name", f"Deck {slot_idx + 1}")
                        if username == "Admin" or (10 <= len(deck) <= 20):
                            # Ensure arrays are big enough
                            while len(users[username].get("decks", [])) <= slot_idx:
                                users[username].setdefault("decks", []).append([])
                            if "deck_names" not in users[username]:
                                users[username]["deck_names"] = [f"Deck {i+1}" for i in range(5)]
                            while len(users[username]["deck_names"]) <= slot_idx:
                                users[username]["deck_names"].append(f"Deck {len(users[username]['deck_names'])+1}")
                            users[username]["decks"][slot_idx] = deck
                            users[username]["deck_names"][slot_idx] = deck_name
                            users[username]["deck"] = deck  # Set as active battle deck
                            users[username]["active_deck_idx"] = slot_idx
                            save_users()
                            await websocket.send_str(json.dumps({"type": "msg", "message": f"Saved {len(deck)} cards to '{deck_name}'!"}))
                            await broadcast_lobby()
                        else:
                            await websocket.send_str(json.dumps({"type": "error", "message": "Deck must be 10-20 cards"}))

                elif action == "select_battle_deck":
                    if username and username in users:
                        slot_idx = int(data.get("slot_idx", 0))
                        all_decks = users[username].get("decks", [])
                        if 0 <= slot_idx < len(all_decks) and len(all_decks[slot_idx]) > 0:
                            users[username]["deck"] = all_decks[slot_idx]
                            users[username]["active_deck_idx"] = slot_idx
                            save_users()
                            await broadcast_lobby()
                        else:
                            await websocket.send_str(json.dumps({"type": "error", "message": f"Deck slot {slot_idx + 1} is empty! Save cards to it first."}))

                elif action == "admin_wipe":
                    target = data.get("target")
                    wipe_type = data.get("wipe_type", "both")
                    can_wipe = username in ["Admin", "PlayTester"]
                    
                    if can_wipe and target in users:
                        if wipe_type in ("inventory", "both"):
                            users[target]["inventory"] = []
                        if wipe_type in ("deck", "both"):
                            users[target]["deck"] = []
                            users[target]["decks"] = [[], [], [], [], []]
                        save_users()
                        # Notify target if online
                        t_sock = users[target].get("socket")
                        if t_sock and not t_sock.closed:
                            try:
                                await t_sock.send_str(json.dumps({
                                    "type": "registered",
                                    "username": target,
                                    "password": users[target]["password"],
                                    "inventory": users[target].get("inventory", []),
                                    "deck": users[target].get("deck", []),
                                    "decks": users[target].get("decks", [[], [], [], [], []]),
                                    "deck_names": users[target].get("deck_names", [f"Deck {i+1}" for i in range(5)]),
                                    "active_deck_idx": 0,
                                    "potions": users[target].get("potions", 0),
                                    "rolls": users[target].get("rolls", 0)
                                }))
                                await t_sock.send_str(json.dumps({"type": "msg", "message": f"⚠️ An admin has wiped your {wipe_type}!"}))
                            except: pass
                        await websocket.send_str(json.dumps({"type": "msg", "message": f"Wiped {target}'s {wipe_type} successfully."}))
                        await broadcast_lobby()
                    else:
                        await websocket.send_str(json.dumps({"type": "error", "message": f"Target '{target}' not found or insufficient permissions."}))

                elif action == "challenge":
                    target = data.get("target")
                    if target in users and target != username:
                        p1_deck = users[username].get("deck", [])
                        if username != "Admin" and len(p1_deck) < 10:
                            await websocket.send_str(json.dumps({"type": "error", "message": "You need a deck of 10-20 cards!"}))
                            continue
                        
                        p2_deck = users[target].get("deck", [])
                        if target != "Admin" and len(p2_deck) < 10:
                            await websocket.send_str(json.dumps({"type": "error", "message": f"{target} doesn't have a valid deck!"}))
                            continue
                            
                        await users[target]["socket"].send_str(json.dumps({"type": "challenged", "by": username}))
                        
                elif action == "accept_challenge":
                    opponent = data.get("by")
                    if opponent in users:
                        asyncio.create_task(start_battle(opponent, username))
                        
                elif action == "play_card":
                    battle_id = users[username].get("battle_id")
                    if battle_id and battle_id in battles:
                        b = battles[battle_id]
                        if b["turn"] == username:
                            idx = data.get("card_index")
                            state = b["players"][username]
                            if 0 <= idx < len(state["hand"]):
                                card = state["hand"][idx]
                                cost = max(1, card.get("manaCost", 1) - 2)
                                uses_left = card.get("uses_left", 2)
                                if uses_left <= 0:
                                    await websocket.send_str(json.dumps({"type": "error", "message": "This card has been played its maximum 2 times!"}))
                                    continue
                                if state["mana"] >= cost and len(state["board"]) < 5:
                                    state["mana"] -= cost
                                    card["uses_left"] = uses_left - 1
                                    # Prevent instant attacking
                                    card["has_attacked"] = True
                                    card["has_used_skill"] = False
                                    state["hand"].pop(idx)
                                    state["board"].append(card)
                                    asyncio.create_task(sync_battle(battle_id))

                elif action == "trade_request":
                    target = data.get("target")
                    if target in users and target != username:
                        import random as _r
                        trade_id = f"trade_{username}_{target}_{_r.randint(1000,9999)}"
                        t_sock = users[target].get("socket")
                        if t_sock and not t_sock.closed:
                            trades[trade_id] = {"p1": username, "p2": target,
                                                "p1_offer": [], "p2_offer": [],
                                                "p1_locked": False, "p2_locked": False,
                                                "p1_confirmed": False, "p2_confirmed": False,
                                                "status": "pending"}
                            try:
                                await t_sock.send_str(json.dumps({"type": "trade_invite", "from": username, "trade_id": trade_id}))
                            except: pass
                        else:
                            await websocket.send_str(json.dumps({"type": "error", "message": f"{target} is offline."}))

                elif action == "accept_trade":
                    trade_id = data.get("trade_id")
                    if trade_id in trades and trades[trade_id]["status"] == "pending":
                        t = trades[trade_id]
                        t["status"] = "active"
                        for p, partner in [(t["p1"], t["p2"]), (t["p2"], t["p1"])]:
                            sock = users[p].get("socket")
                            if sock and not sock.closed:
                                try:
                                    await sock.send_str(json.dumps({"type": "trade_start", "trade_id": trade_id, "partner": partner}))
                                except: pass

                elif action == "decline_trade":
                    trade_id = data.get("trade_id")
                    if trade_id in trades:
                        t = trades.pop(trade_id)
                        p1_sock = users[t["p1"]].get("socket")
                        if p1_sock and not p1_sock.closed:
                            try:
                                await p1_sock.send_str(json.dumps({"type": "trade_cancelled", "message": f"{username} declined your trade request."}))
                            except: pass

                elif action == "trade_offer":
                    trade_id = data.get("trade_id")
                    offer = data.get("offer", [])
                    if trade_id in trades and trades[trade_id]["status"] == "active":
                        t = trades[trade_id]
                        is_p1 = username == t["p1"]
                        if is_p1: t["p1_offer"] = offer; t["p1_locked"] = True
                        else:      t["p2_offer"] = offer; t["p2_locked"] = True
                        # Send personalised update to each player
                        for p in [t["p1"], t["p2"]]:
                            p_is_1 = p == t["p1"]
                            sock = users[p].get("socket")
                            if sock and not sock.closed:
                                try:
                                    await sock.send_str(json.dumps({
                                        "type": "trade_update",
                                        "my_offer": t["p1_offer"] if p_is_1 else t["p2_offer"],
                                        "their_offer": t["p2_offer"] if p_is_1 else t["p1_offer"],
                                        "im_locked": t["p1_locked"] if p_is_1 else t["p2_locked"],
                                        "they_locked": t["p2_locked"] if p_is_1 else t["p1_locked"],
                                        "im_confirmed": t["p1_confirmed"] if p_is_1 else t["p2_confirmed"],
                                        "they_confirmed": t["p2_confirmed"] if p_is_1 else t["p1_confirmed"],
                                    }))
                                except: pass

                elif action == "confirm_trade":
                    trade_id = data.get("trade_id")
                    if trade_id in trades and trades[trade_id]["status"] == "active":
                        t = trades[trade_id]
                        is_p1 = username == t["p1"]
                        if is_p1: t["p1_confirmed"] = True
                        else:     t["p2_confirmed"] = True
                        if t["p1_confirmed"] and t["p2_confirmed"]:
                            # Execute the trade atomically
                            p1n, p2n = t["p1"], t["p2"]
                            p1_give = t["p1_offer"]; p2_give = t["p2_offer"]
                            p1_ids = {c["id"] for c in p1_give}; p2_ids = {c["id"] for c in p2_give}
                            users[p1n]["inventory"] = [c for c in users[p1n]["inventory"] if c["id"] not in p1_ids]
                            users[p2n]["inventory"] = [c for c in users[p2n]["inventory"] if c["id"] not in p2_ids]
                            users[p1n]["inventory"].extend(p2_give)
                            users[p2n]["inventory"].extend(p1_give)
                            save_users()
                            for p, give, receive in [(p1n, p1_give, p2_give), (p2n, p2_give, p1_give)]:
                                sock = users[p].get("socket")
                                if sock and not sock.closed:
                                    try:
                                        await sock.send_str(json.dumps({"type": "trade_complete", "give": give, "receive": receive,
                                                                         "inventory": users[p]["inventory"]}))
                                    except: pass
                            del trades[trade_id]
                        else:
                            # One side confirmed, notify both
                            for p in [t["p1"], t["p2"]]:
                                p_is_1 = p == t["p1"]
                                sock = users[p].get("socket")
                                if sock and not sock.closed:
                                    try:
                                        await sock.send_str(json.dumps({
                                            "type": "trade_update",
                                            "my_offer":    t["p1_offer"] if p_is_1 else t["p2_offer"],
                                            "their_offer": t["p2_offer"] if p_is_1 else t["p1_offer"],
                                            "im_locked":   t["p1_locked"] if p_is_1 else t["p2_locked"],
                                            "they_locked": t["p2_locked"] if p_is_1 else t["p1_locked"],
                                            "im_confirmed": t["p1_confirmed"] if p_is_1 else t["p2_confirmed"],
                                            "they_confirmed": t["p2_confirmed"] if p_is_1 else t["p1_confirmed"],
                                        }))
                                    except: pass

                elif action == "cancel_trade":
                    trade_id = data.get("trade_id")
                    if trade_id and trade_id in trades:
                        t = trades.pop(trade_id)
                        for p in [t["p1"], t["p2"]]:
                            if p != username:
                                sock = users[p].get("socket")
                                if sock and not sock.closed:
                                    try:
                                        await sock.send_str(json.dumps({"type": "trade_cancelled", "message": f"{username} cancelled the trade."}))
                                    except: pass

                elif action == "end_turn":
                    battle_id = users[username].get("battle_id")
                    if battle_id and battle_id in battles:
                        b = battles[battle_id]
                        if b["turn"] == username:
                            opp = b["p2"] if username == b["p1"] else b["p1"]
                            b["turn"] = opp
                            opp_state = b["players"][opp]
                            opp_state["max_mana"] = min(10, opp_state["max_mana"] + 2)
                            opp_state["mana"] = opp_state["max_mana"]
                            if len(opp_state["deck"]) > 0 and len(opp_state["hand"]) < 10:
                                opp_state["hand"].append(opp_state["deck"].pop())
                            # Reset attack/skill flags
                            for card in opp_state["board"]:
                                card["has_attacked"] = False
                                card["has_used_skill"] = False
                            asyncio.create_task(sync_battle(battle_id))

                elif action == "attack":
                    battle_id = users[username].get("battle_id")
                    if battle_id and battle_id in battles:
                        b = battles[battle_id]
                        if b["turn"] == username:
                            opp = b["p2"] if username == b["p1"] else b["p1"]
                            my_board = b["players"][username]["board"]
                            opp_board = b["players"][opp]["board"]
                            my_idx, target_idx = data.get("my_idx"), data.get("target_idx")
                            if my_idx is not None and 0 <= my_idx < len(my_board):
                                attacker = my_board[my_idx]
                                if not attacker.get("has_attacked"):
                                    attacker["has_attacked"] = True
                                    # Card-vs-card attack
                                    if target_idx is not None and 0 <= target_idx < len(opp_board):
                                        target = opp_board[target_idx]
                                        
                                        # PASSIVE ENGINE (Simplified)
                                        atk_val = attacker["attack"]
                                        tgt_atk = target["attack"]
                                        
                                        # Lifesteal
                                        if "Lifesteal" in attacker.get("ability", ""):
                                            heal_amt = math.floor(atk_val * 0.2)
                                            b["players"][username]["hp"] = min(b["players"][username]["hp"] + heal_amt, 4000)
                                        
                                        # Armor Pierce
                                        if "Armor Pierce" in attacker.get("ability", ""):
                                            atk_val += math.floor(atk_val * 0.15)
                                            
                                        # Frenzy
                                        if "Frenzy" in attacker.get("ability", ""):
                                            attacker["attack"] += math.floor(attacker["attack"] * 0.05)
                                            
                                        # Resolve Damage
                                        target["hp"] -= atk_val
                                        
                                        # Double Strike
                                        if "Double Strike" in attacker.get("ability", "") and random.random() < 0.25:
                                            target["hp"] -= atk_val
                                        
                                        # Counter Attack
                                        attacker["hp"] -= tgt_atk
                                        
                                        if attacker["hp"] <= 0:  my_board.remove(attacker)
                                        if target["hp"] <= 0:    opp_board.remove(target)
                                        asyncio.create_task(sync_battle(battle_id))
                                    # Face attacks are now handled via declare_face_attack

                elif action == "declare_face_attack":
                    # Attacker declares intent to hit opponent's player — gives defender chance to block
                    battle_id = users[username].get("battle_id")
                    if battle_id and battle_id in battles:
                        b = battles[battle_id]
                        if b["turn"] == username and not b.get("pending_attack"):
                            opp = b["p2"] if username == b["p1"] else b["p1"]
                            my_board = b["players"][username]["board"]
                            my_idx = data.get("my_idx")
                            if my_idx is not None and 0 <= my_idx < len(my_board):
                                attacker = my_board[my_idx]
                                if not attacker.get("has_attacked"):
                                    # Mark as attacked (committed)
                                    attacker["has_attacked"] = True
                                    # Store pending attack state
                                    b["pending_attack"] = {
                                        "attacker_name": username,
                                        "attacker_idx":  my_idx,
                                        "attacker_card": copy.deepcopy(attacker)
                                    }
                                    # Ask defender to block
                                    defender_board = b["players"][opp]["board"]
                                    opp_sock = users[opp].get("socket")
                                    if opp_sock and not opp_sock.closed:
                                        try:
                                            await opp_sock.send_str(json.dumps({
                                                "type":          "block_request",
                                                "attacker_name": username,
                                                "attacker_card": attacker,
                                                "my_board":      defender_board
                                            }))
                                        except: pass
                                    asyncio.create_task(sync_battle(battle_id))

                elif action == "submit_block":
                    # Defender responds to a pending face attack with 0 or more blockers
                    battle_id = users[username].get("battle_id")
                    if battle_id and battle_id in battles:
                        b = battles[battle_id]
                        pending = b.get("pending_attack")
                        if pending and pending["attacker_name"] != username:
                            attacker_name      = pending["attacker_name"]
                            attacker_snap      = pending["attacker_card"]  # snapshot (for stats)
                            blocker_indices    = data.get("blocker_indices", [])

                            defender_board     = b["players"][username]["board"]
                            attacker_board     = b["players"][attacker_name]["board"]

                            # Locate the live attacker card on the board (by name match + has_attacked)
                            live_attacker = None
                            for c in attacker_board:
                                if c.get("name") == attacker_snap.get("name") and c.get("has_attacked"):
                                    live_attacker = c
                                    break

                            atk_power = attacker_snap.get("attack", 0)

                            if not blocker_indices:
                                # No block — full attacker damage to defender HP
                                damage = atk_power
                                # Passives on face attack
                                if "Assassinate" in attacker_snap.get("ability", "") and random.random() < 0.05:
                                    damage *= 2
                                if "Cosmic Smite" in attacker_snap.get("ability", ""):
                                    damage += 500
                                
                                b["players"][username]["hp"] -= damage
                                b["pending_attack"] = None
                                if b["players"][username]["hp"] <= 0:
                                    asyncio.create_task(end_battle(battle_id, attacker_name))
                                    continue
                            else:
                                # Block resolution:
                                valid_blockers = [defender_board[i] for i in blocker_indices
                                                  if 0 <= i < len(defender_board)]
                                total_counter = 0
                                for blocker in valid_blockers:
                                    # Thick Hide passive
                                    reduced_dmg = atk_power
                                    if "Thick Hide" in blocker.get("ability", ""):
                                        reduced_dmg = max(0, atk_power - 100)
                                    blocker["hp"] -= reduced_dmg
                                    total_counter += blocker["attack"]

                                if live_attacker:
                                    # Parry chance
                                    if "Parry" in live_attacker.get("ability", "") and random.random() < 0.3:
                                        pass
                                    else:
                                        live_attacker["hp"] -= total_counter
                                        
                                    if live_attacker["hp"] <= 0 and live_attacker in attacker_board:
                                        attacker_board.remove(live_attacker)

                                # Remove dead blockers
                                b["players"][username]["board"] = [
                                    c for c in defender_board if c.get("hp", 1) > 0
                                ]
                                b["pending_attack"] = None

                            asyncio.create_task(sync_battle(battle_id))

                elif action == "activate_skill":
                    battle_id = users[username].get("battle_id")
                    if battle_id and battle_id in battles:
                        b = battles[battle_id]
                        if b["turn"] == username:
                            my_board = b["players"][username]["board"]
                            opp = b["p2"] if username == b["p1"] else b["p1"]
                            my_idx = data.get("my_idx")
                            state = b["players"][username]
                            
                            if 0 <= my_idx < len(my_board):
                                card = my_board[my_idx]
                                cost = card.get("activeCost", 1)
                                if state["mana"] >= cost and not card.get("has_used_skill"):
                                    state["mana"] -= cost
                                    card["has_used_skill"] = True
                                    
                                    # ANTI-CHEAT: Server-side skill validation
                                    # (In a real app, we'd look up the card in a master DB by ID)
                                    # For now, we at least ensure it exists in the board state
                                    
                                    if "Heal" in card.get("active", ""):
                                        state["hp"] = min(state["hp"] + 200, 4000)
                                    elif "FATAL_ERROR" in card.get("active", ""):
                                        b["players"][opp]["hp"] = 0
                                        asyncio.create_task(end_battle(battle_id, username))
                                        continue
                                    else:
                                        # Standard scaling
                                        dmg = cost * 25
                                        if "Power Strike" in card.get("active", ""): dmg += 50
                                        b["players"][opp]["hp"] -= dmg
                                        
                                        if b["players"][opp]["hp"] <= 0:
                                            asyncio.create_task(end_battle(battle_id, username))
                                            continue
                                            
                                    asyncio.create_task(sync_battle(battle_id))
                        
                elif action == "ban_target":
                    if username in ["Admin", "PlayTester"]:
                        target = data.get("target")
                        if target in users:
                            users[target]["is_banned"] = True
                            targets_sock = users[target].get("socket")
                            if targets_sock and not targets_sock.closed:
                                await targets_sock.send_str(json.dumps({"type": "error", "message": "YOU HAVE BEEN PERMANENTLY BANNED BY THE ADMIN."}))
                                try: await targets_sock.close()
                                except: pass
                            save_users()
                            await websocket.send_str(json.dumps({"type": "msg", "message": f"Target {target} banned."}))
                            await broadcast_lobby()
                
                elif action == "unban_target":
                    if username in ["Admin", "PlayTester"]:
                        target = data.get("target")
                        if target in users:
                            users[target]["is_banned"] = False
                            save_users()
                            await websocket.send_str(json.dumps({"type": "msg", "message": f"Target {target} unbanned."}))
                            await broadcast_lobby()

                elif action == "admin_wipe_testers":
                    if username in ["Admin", "PlayTester"]:
                        count = 0
                        for uname in list(users.keys()):
                            if "Tester" in uname or "tester" in uname:
                                users[uname]["inventory"] = []
                                users[uname]["deck"] = []
                                users[uname]["decks"] = [[], [], [], [], []]
                                count += 1
                        save_users()
                        await websocket.send_str(json.dumps({"type": "msg", "message": f"Wiped {count} tester accounts."}))
                        await broadcast_lobby()
                
                elif action == "spawn_admin_card":
                    if username == "Admin": 
                        target = data.get("target")
                        if not target or target not in users:
                            await websocket.send_str(json.dumps({"type": "error", "message": f"Target user '{target}' not found!"}))
                            continue
                        
                        admin_card = {
                            "id": "ADMIN_GLITCH_" + str(uuid.uuid4())[:4],
                            "name": "ERR_SYS_OVERRIDE",
                            "type": "God",
                            "rarity": "AdminLevel",
                            "image": "assets/spell_2.png",
                            "ability": "Corrupts the opponent's memory buffer causing immediate fatal deletion.",
                            "attack": 999999,
                            "hp": 999999,
                            "maxHp": 999999,
                            "manaCost": 1,
                            "activeCost": 1,
                            "active": "FATAL_ERROR: Delete Target"
                        }
                        users[target].setdefault("inventory", []).append(admin_card)
                        save_users()
                        
                        # Sync target
                        t_sock = users[target].get("socket")
                        if t_sock and not t_sock.closed:
                            await t_sock.send_str(json.dumps({
                                "type": "registered", 
                                "username": target, 
                                "password": users[target]["password"], 
                                "inventory": users[target].get("inventory", []), 
                                "deck": users[target].get("deck", [])
                            }))
                        await websocket.send_str(json.dumps({"type": "msg", "message": f"Admin card spawned for {target}."}))
                
                elif action == "admin_give_card":
                    if username in ["Admin", "PlayTester"]:
                        target = data.get("target")
                        # IMPROVEMENT: If no card provided, generate a random one based on rarity/type
                        card = data.get("card")
                        if not card:
                            r = data.get("rarity", "Epic")
                            if username == "PlayTester" and r == "AdminLevel":
                                await websocket.send_str(json.dumps({"type": "error", "message": "PlayTesters cannot give AdminLevel cards!"}))
                                continue
                            t = data.get("ctype")
                            card = generate_procedural_card(r, t)
                            
                        if target in users and card:
                            users[target].setdefault("inventory", []).append(card)
                            save_users()
                            target_sock = users[target].get("socket")
                            if target_sock and not target_sock.closed:
                                await target_sock.send_str(json.dumps({
                                    "type": "registered", 
                                    "username": target, 
                                    "password": users[target]["password"], 
                                    "inventory": users[target].get("inventory", []), 
                                    "deck": users[target].get("deck", [])
                                }))
                            await websocket.send_str(json.dumps({"type": "msg", "message": f"Card injected into {target}'s inventory."}))
                        else:
                            await websocket.send_str(json.dumps({"type": "error", "message": f"Target {target} not found."}))
                
                elif action == "admin_give_potions":
                    if username in ["Admin", "PlayTester"]:
                        target = data.get("target")
                        amt = data.get("amount", 1)
                        if target in users:
                            users[target]["potions"] = users[target].get("potions", 0) + amt
                            save_users()
                            t_sock = users[target].get("socket")
                            if t_sock and not t_sock.closed:
                                await t_sock.send_str(json.dumps({
                                    "type": "potion_sync",
                                    "potions": users[target]["potions"]
                                }))
                            await websocket.send_str(json.dumps({"type": "msg", "message": f"Gave {target} {amt} potions."}))
                        else:
                            await websocket.send_str(json.dumps({"type": "error", "message": f"Target not found."}))
                
                elif action == "admin_give_rolls":
                    if username in ["Admin", "PlayTester"]:
                        target = data.get("target")
                        amt = data.get("amount", 1)
                        if target in users:
                            users[target]["rolls"] = users[target].get("rolls", 0) + amt
                            save_users()
                            t_sock = users[target].get("socket")
                            if t_sock and not t_sock.closed:
                                await t_sock.send_str(json.dumps({
                                    "type": "rolls_sync",
                                    "rolls": users[target]["rolls"]
                                }))
                            await websocket.send_str(json.dumps({"type": "msg", "message": f"Gave {target} {amt} rolls."}))
                        else:
                            await websocket.send_str(json.dumps({"type": "error", "message": f"Target not found."}))
                            
                elif action == "admin_ip_ban":
                    if username == "Admin":
                        ip_to_ban = data.get("ip")
                        if ip_to_ban:
                            banned_ips.add(ip_to_ban)
                            save_banned_ips(banned_ips)
                            await websocket.send_str(json.dumps({"type": "msg", "message": f"IP {ip_to_ban} PERMANENTLY BANNED."}))
                        else:
                            # Ban by target username
                            target = data.get("target")
                            if target in users:
                                await websocket.send_str(json.dumps({"type": "error", "message": "Please provide an IP address."}))

                elif action == "drink_potion":
                    if users[username].get("potions", 0) > 0:
                        users[username]["potions"] -= 1
                        save_users()
                        await websocket.send_str(json.dumps({
                            "type": "potion_consumed",
                            "potions": users[username]["potions"]
                        }))
                    else:
                        await websocket.send_str(json.dumps({"type": "error", "message": "You don't have any potions!"}))
                        
                elif action == "claim_wager":
                    target = data.get("target")
                    card_ids = data.get("card_ids", [])
                    # Enforce exactly 1 card plundered
                    if target in users and len(card_ids) == 1:
                        stolen_cards = []
                        stolen_id = card_ids[0]
                        
                        # 1. Collect the card data from ANY location first
                        # (Target could have it in inventory, deck, or any saved slot)
                        source_lists = [users[target].get("inventory", []), users[target].get("deck", [])]
                        if "decks" in users[target]:
                            source_lists.extend(users[target]["decks"])
                            
                        # Find the first matching card to give to winner
                        found_card = None
                        for sl in source_lists:
                            for c in sl:
                                if c.get("id") == stolen_id:
                                    found_card = copy.deepcopy(c)
                                    break
                            if found_card: break
                            
                        if found_card:
                            stolen_cards.append(found_card)
                            
                            # 2. Aggressively remove EVERY instance of this ID from ALL loser locations
                            # (This prevents accidental duplication if the card was tucked in multiple places)
                            users[target]["inventory"] = [c for c in users[target].get("inventory", []) if c.get("id") != stolen_id]
                            users[target]["deck"] = [c for c in users[target].get("deck", []) if c.get("id") != stolen_id]
                            
                            if "decks" in users[target]:
                                for i in range(len(users[target]["decks"])):
                                    users[target]["decks"][i] = [c for c in users[target]["decks"][i] if c.get("id") != stolen_id]
                            
                            # Give to winner
                            users[username].setdefault("inventory", []).extend(stolen_cards)
                            save_users()
                        
                        # Sync Target
                        t_sock = users[target].get("socket")
                        if t_sock and not t_sock.closed:
                            try:
                                await t_sock.send_str(json.dumps({
                                    "type": "registered", 
                                    "username": target, 
                                    "password": users[target]["password"], 
                                    "inventory": users[target].get("inventory", []), 
                                    "deck": users[target].get("deck", []),
                                    "potions": users[target].get("potions", 0)
                                }))
                                await t_sock.send_str(json.dumps({"type": "msg", "message": f"{username} won the duel and extracted {len(stolen_cards)} cards from your account!"}))
                            except: pass
                            
                        # Sync Winner
                        try:
                            await websocket.send_str(json.dumps({
                                "type": "registered", 
                                "username": username, 
                                "password": users[username]["password"], 
                                "inventory": users[username].get("inventory", []), 
                                "deck": users[username].get("deck", []),
                                "potions": users[username].get("potions", 0)
                            }))
                            await websocket.send_str(json.dumps({"type": "msg", "message": f"Successfully plundered {len(stolen_cards)} cards!"}))
                        except: pass
                        
            elif msg.type == aiohttp.WSMsgType.ERROR:
                print('ws connection closed with exception %s' % websocket.exception())
    finally:
        # We no longer delete the user's data on disconnect. We just clear their socket reference
        if username in users:
            users[username]["socket"] = None
            
            # DISCONNECT PENALTY: Award win to opponent
            battle_id = users[username].get("battle_id")
            if battle_id and battle_id in battles:
                b = battles[battle_id]
                opp = b["p2"] if username == b["p1"] else b["p1"]
                # Since winner is awarded loot, we trigger the full end_battle flow
                asyncio.create_task(end_battle(battle_id, opp))
                
            asyncio.create_task(broadcast_lobby())
            
    return websocket

async def broadcast_lobby():
    # Prepare data versions
    online_usernames = [p for p in users if users[p]["socket"] is not None and not users[p]["socket"].closed]
    
    def get_user_status(uname):
        if users[uname].get("battle_id"):
            return "In Battle"
        return "Waiting"

    admin_data = [
        {
            "username": p, 
            "deck_ready": len(users[p]["deck"]) >= 10,
            "ip": users[p].get("last_ip", "Unknown"),
            "status": get_user_status(p)
        } for p in online_usernames
    ]
    
    public_data = [
        {
            "username": p, 
            "deck_ready": len(users[p]["deck"]) >= 10,
            "status": get_user_status(p)
        } for p in online_usernames
    ]
    
    admin_msg = json.dumps({"type": "lobby_update", "players": admin_data})
    public_msg = json.dumps({"type": "lobby_update", "players": public_data})
    
    for uname, p in users.items():
        sock = p.get("socket")
        if sock and not sock.closed:
            try:
                # Admins get IP data, others get public data
                msg = admin_msg if uname in ["Admin", "PlayTester"] else public_msg
                await sock.send_str(msg)
            except:
                pass

battles = {}
trades = {}  # trade_id -> {p1, p2, p1_offer, p2_offer, p1_locked, p2_locked, p1_confirmed, p2_confirmed}


async def start_battle(p1, p2):
    import random
    
    deck1 = copy.deepcopy(users[p1]["deck"])
    deck2 = copy.deepcopy(users[p2]["deck"])
    random.shuffle(deck1)
    random.shuffle(deck2)
    
    # Draw initial hand of 5
    hand1 = [deck1.pop() for _ in range(min(5, len(deck1)))]
    hand2 = [deck2.pop() for _ in range(min(5, len(deck2)))]

    # Initialize uses_left=2 for all cards (max 2 plays per card)
    for card in deck1 + hand1:
        card['uses_left'] = 2
    for card in deck2 + hand2:
        card['uses_left'] = 2
    
    battle_id = f"{p1}_vs_{p2}_{random.randint(1000,9999)}"
    
    battles[battle_id] = {
        "p1": p1,
        "p2": p2,
        "turn": p1,
        "pending_attack": None,
        "players": {
            p1: {
                "hp": 2000,
                "mana": 1,
                "max_mana": 1,
                "deck": deck1,
                "hand": hand1,
                "board": []
            },
            p2: {
                "hp": 2000,
                "mana": 1,
                "max_mana": 1,
                "deck": deck2,
                "hand": hand2,
                "board": []
            }
        }
    }
    
    users[p1]["battle_id"] = battle_id
    users[p2]["battle_id"] = battle_id
    
    msg = json.dumps({"type": "battle_start", "p1": p1, "p2": p2})
    try:
        if users[p1].get("socket") and not users[p1]["socket"].closed: await users[p1]["socket"].send_str(msg)
    except: pass
    try:
        if users[p2].get("socket") and not users[p2]["socket"].closed: await users[p2]["socket"].send_str(msg)
    except: pass
    
    await sync_battle(battle_id)

async def sync_battle(battle_id):
    if battle_id not in battles: return
    b = battles[battle_id]
    
    p1 = b["p1"]
    p2 = b["p2"]
    
    for p in [p1, p2]:
        opp = p2 if p == p1 else p1
        
        my_state = b["players"][p]
        opp_state = b["players"][opp]
        
        sync_msg = {
            "type": "battle_sync",
            "turn": b["turn"],
            "my_name": p,
            "my_hp": my_state["hp"],
            "my_mana": my_state["mana"],
            "my_max_mana": my_state["max_mana"],
            "my_hand": my_state["hand"],
            "my_board": my_state["board"],
            "opp_name": opp,
            "opp_hp": opp_state["hp"],
            "opp_mana": opp_state["mana"],
            "opp_max_mana": opp_state["max_mana"],
            "opp_hand_count": len(opp_state["hand"]),
            "opp_board": opp_state["board"],
            "pending_attack": b.get("pending_attack") is not None
        }
        
        sock = users[p].get("socket")
        if sock and not sock.closed:
            try:
                await sock.send_str(json.dumps(sync_msg))
            except: pass

async def end_battle(battle_id, winner):
    if battle_id not in battles: return
    b = battles[battle_id]
    p1, p2 = b["p1"], b["p2"]
    
    result_p1 = {"type": "battle_end", "winner": winner, "winner_text": f"🏆 {winner} WON THE BATTLE 🏆"}
    result_p2 = {"type": "battle_end", "winner": winner, "winner_text": f"🏆 {winner} WON THE BATTLE 🏆"}
    
    try: await users[p1]["socket"].send_str(json.dumps(result_p1))
    except: pass
    try: await users[p2]["socket"].send_str(json.dumps(result_p2))
    except: pass
    
    # Economy — update rolls
    winner_name = winner
    loser_name = p2 if winner == p1 else p1

    users[winner_name]["rolls"] = users[winner_name].get("rolls", 0) + 5
    users[loser_name]["rolls"] = users[loser_name].get("rolls", 0) + 1
    save_users()
    
    # Sync roll counts to both players immediately
    for name, label in [(winner_name, "+5 rolls!"), (loser_name, "+1 roll!")]:
        sock = users[name].get("socket")
        if sock and not sock.closed:
            try:
                await sock.send_str(json.dumps({
                    "type": "rolls_sync",
                    "rolls": users[name]["rolls"]
                }))
            except: pass
    
    # Looting Phase
    # Aggregate cards from inventory, active deck, and ALL saved deck slots
    all_cards = users[loser_name].get("inventory", []) + users[loser_name].get("deck", [])
    if "decks" in users[loser_name]:
        for d in users[loser_name]["decks"]:
            all_cards.extend(d)
    
    # Unique by ID
    seen_ids = set()
    loser_cards = []
    for c in all_cards:
        if c.get("id") not in seen_ids:
            loser_cards.append(c)
            seen_ids.add(c.get("id"))

    winner_sock = users[winner_name].get("socket")
    if winner_sock and not winner_sock.closed:
        try:
            await winner_sock.send_str(json.dumps({
                "type": "looting_phase",
                "target": loser_name,
                "cards": loser_cards
            }))
        except: pass
        
    del battles[battle_id]
    users[p1]["battle_id"] = None
    users[p2]["battle_id"] = None

async def potion_loop():
    while True:
        await asyncio.sleep(300) # Every 5 minutes
        for p in users.values():
            p["potions"] = p.get("potions", 0) + 1
        save_users()
        for p in users.values():
            sock = p.get("socket")
            if sock and not sock.closed:
                try:
                    await sock.send_str(json.dumps({
                        "type": "potion_sync",
                        "potions": p["potions"]
                    }))
                except:
                    pass

async def index_handler(request):
    return web.FileResponse('./index.html')

async def start_background_tasks(app):
    app['potion_task'] = asyncio.create_task(potion_loop())

async def cleanup_background_tasks(app):
    app['potion_task'].cancel()
    await app['potion_task']

def main():
    app = web.Application()
    
    # Setup routes
    app.router.add_get('/', index_handler)
    app.router.add_get('/ws', websocket_handler)
    
    # Optionally serve the rest of the directory statically
    app.router.add_static('/', '.', show_index=True)
    
    app.on_startup.append(start_background_tasks)
    app.on_cleanup.append(cleanup_background_tasks)
    
    print("Starting combined HTTP + WebSocket server on port 8000...")
    web.run_app(app, host='0.0.0.0', port=8000)

if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("Shutting down servers...")

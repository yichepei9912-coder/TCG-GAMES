import re

with open("server.py", "r") as f:
    content = f.read()

# 1. Add json file saving and load
top_imports = """import asyncio
import json
import logging
from aiohttp import web
import aiohttp
import math
import copy
import os

DB_FILE = 'users.json'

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
users = load_users() # username -> { socket, inventory, deck, decks, active_deck_idx, password, potions, rolls }
"""
content = re.sub(r'import asyncio.*?users = \{\} # username -> \{ socket, inventory, deck, password, potions \}', top_imports, content, flags=re.DOTALL)

# 2. Add Ping/Pong and update Admin
websocket_handler = """async def websocket_handler(request):
    websocket = web.WebSocketResponse(heartbeat=10.0)
    await websocket.prepare(request)
"""
content = re.sub(r'async def websocket_handler\(request\):\n    websocket = web\.WebSocketResponse\(\)\n    await websocket\.prepare\(request\)', websocket_handler, content)

admin_logic = """                    if requested == "Admin":
                        if password != "ADMIN_SECURE_PASS":
                            await websocket.send_str(json.dumps({"type": "error", "message": "Invalid Admin password!"}))
                            continue"""

content = re.sub(r'                    if requested == "Admin":.*?continue', admin_logic, content, count=1, flags=re.DOTALL)

# 3. Add rolls and defaults
new_user_logic = """                        # New user
                        username = requested
                        users[username] = {"socket": websocket, "inventory": [], "deck": [], "decks": [[]], "active_deck_idx": 0, "password": password, "potions": 0, "rolls": 10}
                        save_users()
                        await websocket.send_str(json.dumps({
                            "type": "registered", 
                            "username": username,
                            "password": password,
                            "inventory": [],
                            "deck": [],
                            "potions": 0,
                            "rolls": 10
                        }))
                        await broadcast_lobby()"""
content = re.sub(r'                        # New user\n                        username = requested\n                        users\[username\] = \{"socket": websocket, "inventory": \[\], "deck": \[\], "password": password, "potions": 0\}\n                        await websocket\.send_str\(json\.dumps\(\{\n                            "type": "registered", \n                            "username": username,\n                            "password": password,\n                            "inventory": \[\],\n                            "deck": \[\],\n                            "potions": 0\n                        \}\)\)\n                        await broadcast_lobby\(\)', new_user_logic, content)

# Update reconnect logic
reconnect_logic = """                        username = requested
                        users[username]["socket"] = websocket
                        # Ensure fields exist
                        if "rolls" not in users[username]: users[username]["rolls"] = 10
                        if "decks" not in users[username]: users[username]["decks"] = [users[username].get("deck", [])]
                        if "active_deck_idx" not in users[username]: users[username]["active_deck_idx"] = 0
                        await websocket.send_str(json.dumps({
                            "type": "registered", 
                            "username": username,
                            "password": password,
                            "inventory": users[username].get("inventory", []),
                            "deck": users[username].get("deck", []),
                            "potions": users[username].get("potions", 0),
                            "rolls": users[username].get("rolls", 10),
                            "decks": users[username].get("decks", []),
                            "active_deck_idx": users[username].get("active_deck_idx", 0)
                        }))
                        await broadcast_lobby()"""
content = re.sub(r'                        username = requested\n                        users\[username\]\["socket"\] = websocket\n                        await websocket\.send_str\(json\.dumps\(\{\n                            "type": "registered", \n                            "username": username,\n                            "password": password,\n                            "inventory": users\[username\]\.get\("inventory", \[\]\),\n                            "deck": users\[username\]\.get\("deck", \[\]\),\n                            "potions": users\[username\]\.get\("potions", 0\)\n                        \}\)\)\n                        await broadcast_lobby\(\)', reconnect_logic, content)


with open("server_temp.py", "w") as f:
    f.write(content)


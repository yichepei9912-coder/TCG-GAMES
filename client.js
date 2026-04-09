const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
const wsUrl = `${protocol}//${window.location.host}/ws`;
const ws = new WebSocket(wsUrl);
window.ws = ws;

let myUsername = null;
let ACTIVE_DECK = [];
// INVENTORY is exposed globally from gacha.js

// UI Elements
const authOverlay = document.getElementById('authOverlay');
const usernameInput = document.getElementById('usernameInput');
const passwordInput = document.getElementById('passwordInput');
const loginBtn = document.getElementById('loginBtn');
const authError = document.getElementById('authError');
const logoutBtn = document.getElementById('logoutBtn');

// Admin Elements
const adminPanel = document.getElementById('adminPanel');
const banInput = document.getElementById('banInput');
const banSubmitBtn = document.getElementById('banSubmitBtn');
const spawnAdminBtn = document.getElementById('spawnAdminBtn');
const giftTarget = document.getElementById('giftTarget');
const giftRarity = document.getElementById('giftRarity');
const giftType = document.getElementById('giftType');
const adminGiveBtn = document.getElementById('adminGiveBtn');

// Inspector Elements
const cardInspectOverlay = document.getElementById('cardInspectOverlay');
const inspectTitle = document.getElementById('inspectTitle');
const inspectCardRender = document.getElementById('inspectCardRender');
const inspectEquipBtn = document.getElementById('inspectEquipBtn');
const inspectDeleteBtn = document.getElementById('inspectDeleteBtn');
const inspectCloseBtn = document.getElementById('inspectCloseBtn');
let currentlyInspectedCardIdx = null;
let currentlyInspectedSource = null;

// Looting Elements
const lootOverlay = document.getElementById('lootOverlay');
const lootContainer = document.getElementById('lootContainer');
const stealCardsBtn = document.getElementById('stealCardsBtn');
let selectedLootIds = [];
let lootTargetName = "";

// Potion & Delete Elements
const potionCount = document.getElementById('potionCount');
const luckActiveIndicator = document.getElementById('luckActiveIndicator');
const drinkBtn = document.getElementById('drinkBtn');
const deleteAllBtn = document.getElementById('deleteAllBtn');
const potionTarget = document.getElementById('potionTarget');
const potionAmt = document.getElementById('potionAmt');
const adminGivePotionBtn = document.getElementById('adminGivePotionBtn');

const rollsTarget = document.getElementById('rollsTarget');
const rollsAmt = document.getElementById('rollsAmt');
const adminGiveRollsBtn = document.getElementById('adminGiveRollsBtn');
const ipBanBtn = document.getElementById('ipBanBtn');
const ipBanInput = document.getElementById('ipBanInput');

let POTIONS = 0;
let ROLLS = 0;
window.luckActive = false;

// Multi-deck state
let DECKS = [[], [], [], [], []];
let DECK_NAMES = ['Deck 1', 'Deck 2', 'Deck 3', 'Deck 4', 'Deck 5'];
let ACTIVE_SLOT = 0;
let pendingChallengeTarget = null;

// Player action modal + Trade state
let actionModalTarget = null;
let tradeState = {
    partner: null, tradeId: null, myOffer: [], theirOffer: [],
    myLocked: false, theirLocked: false, myConfirmed: false, theirConfirmed: false
};

function renderRolls() {
    const rollsCount = document.getElementById('rollsCount');
    if (rollsCount) rollsCount.innerText = ROLLS;
    // Disable pull button if out of rolls (except Admin)
    const pullBtn = document.getElementById('pullButton');
    if (pullBtn) {
        if (ROLLS <= 0 && myUsername !== 'Admin') {
            pullBtn.disabled = true;
            pullBtn.title = 'No rolls left! Win a battle to earn more.';
        } else {
            pullBtn.disabled = false;
            pullBtn.title = '';
        }
    }
}

const connStatus = document.getElementById('connStatus');
const onlinePlayersList = document.getElementById('onlinePlayersList');

const inventoryList = document.getElementById('inventoryList');
const deckList = document.getElementById('deckList');
const deckCountVal = document.getElementById('deckCountVal');
const saveDeckBtn = document.getElementById('saveDeckBtn');

const challengePopup = document.getElementById('challengePopup');
const challengeText = document.getElementById('challengeText');
const acceptChallengeBtn = document.getElementById('acceptChallengeBtn');
const declineChallengeBtn = document.getElementById('declineChallengeBtn');

const battleOverlay = document.getElementById('battleOverlay');
const battleLog = document.getElementById('battleLog');
const closeBattleBtn = document.getElementById('closeBattleBtn');

let currentChallenger = null;

// --- LOGIN ---
ws.onopen = () => {
    connStatus.innerText = "● Server Connected";

    // Auto-Login if username was cached
    const savedName = localStorage.getItem('tcg_username');
    const savedPass = localStorage.getItem('tcg_password');
    if (savedName && savedPass) {
        ws.send(JSON.stringify({ action: "register", username: savedName, password: savedPass }));
    }
};

ws.onclose = () => {
    connStatus.innerText = "○ Disconnected";
    connStatus.style.color = "#ef4444";
};

loginBtn.addEventListener('click', () => {
    const desired = usernameInput.value.trim();
    const pass = passwordInput.value.trim();

    if (desired.length < 3) {
        authError.innerText = "Username must be at least 3 characters.";
        return;
    }
    if (pass.length < 1) {
        authError.innerText = "Password cannot be empty.";
        return;
    }
    ws.send(JSON.stringify({ action: "register", username: desired, password: pass }));
});

logoutBtn.addEventListener('click', () => {
    localStorage.removeItem('tcg_username');
    localStorage.removeItem('tcg_password');
    location.reload();
});

// Admin binds
banSubmitBtn.addEventListener('click', () => {
    ws.send(JSON.stringify({ action: "ban_target", target: banInput.value.trim() }));
});

spawnAdminBtn.addEventListener('click', () => {
    ws.send(JSON.stringify({
        action: "spawn_admin_card",
        target: giftTarget.value.trim() 
    }));
});

adminGiveBtn.addEventListener('click', () => {
    const target = giftTarget.value.trim();
    if (target.length < 1) { alert("Must specify target."); return; }

    const specRarity = giftRarity.value;
    const specType = giftType.value;

    // Server now handles generation if card is omitted or we send specific params
    ws.send(JSON.stringify({
        action: "admin_give_card",
        target: target,
        rarity: specRarity,
        ctype: specType
    }));
});

const unbanSubmitBtn = document.getElementById('unbanSubmitBtn');
if (unbanSubmitBtn) {
    unbanSubmitBtn.addEventListener('click', () => {
        const t = document.getElementById('banInput').value.trim();
        if (!t) { alert("Enter a target username."); return; }
        ws.send(JSON.stringify({ action: "unban_target", target: t }));
    });
}

adminGivePotionBtn.addEventListener('click', () => {
    ws.send(JSON.stringify({ action: "admin_give_potions", target: potionTarget.value.trim(), amount: parseInt(potionAmt.value) }));
});

adminGiveRollsBtn.addEventListener('click', () => {
    ws.send(JSON.stringify({ action: "admin_give_rolls", target: rollsTarget.value.trim(), amount: parseInt(rollsAmt.value) }));
});

drinkBtn.addEventListener('click', () => {
    if (POTIONS > 0 && !window.luckActive) {
        ws.send(JSON.stringify({ action: "drink_potion" }));
    } else if (POTIONS <= 0) {
        alert("You have no luck potions left!");
    } else {
        alert("Luck effect is already active!");
    }
});

deleteAllBtn.addEventListener('click', () => {
    if (confirm("Are you sure you want to completely clear your Inventory? This cannot be undone! (Note: Your decks will NOT be deleted)")) {
        ws.send(JSON.stringify({ action: "delete_cards", mode: "all" }));
    }
});

stealCardsBtn.addEventListener('click', () => {
    if (selectedLootIds.length !== 1) {
        alert("Please select exactly 1 card to steal!");
        return;
    }
    ws.send(JSON.stringify({ action: "claim_wager", target: lootTargetName, card_ids: selectedLootIds }));
    lootOverlay.classList.add('hidden');
});

inspectCloseBtn.addEventListener('click', () => {
    cardInspectOverlay.classList.add('hidden');
});

inspectEquipBtn.addEventListener('click', () => {
    if (currentlyInspectedSource === 'INVENTORY') {
        if (ACTIVE_DECK.length >= 20 && myUsername !== "Admin") {
            alert("Deck is full! Maximum 20 cards.");
            return;
        }
        const card = INVENTORY[currentlyInspectedCardIdx];
        ACTIVE_DECK.push(card);
        INVENTORY.splice(currentlyInspectedCardIdx, 1);
    } else {
        // Move from deck back to inv
        const card = ACTIVE_DECK[currentlyInspectedCardIdx];
        INVENTORY.push(card);
        ACTIVE_DECK.splice(currentlyInspectedCardIdx, 1);
    }

    cardInspectOverlay.classList.add('hidden');
    renderInventory();
    renderDeck();
});

inspectDeleteBtn.addEventListener('click', () => {
    if (currentlyInspectedSource === 'INVENTORY') {
        const card = INVENTORY[currentlyInspectedCardIdx];
        if (confirm(`Permanently delete '${card.name}'?`)) {
            ws.send(JSON.stringify({ action: "delete_cards", mode: "single", ids: [card.id] }));
            cardInspectOverlay.classList.add('hidden');
        }
    } else {
        // Just remove from deck locally for now (Deck saving is handled by saveDeckBtn)
        ACTIVE_DECK.splice(currentlyInspectedCardIdx, 1);
        cardInspectOverlay.classList.add('hidden');
        renderDeck();
    }
});

// --- MESSAGES ---
ws.onmessage = (event) => {
    const data = JSON.parse(event.data);

    if (data.type === "error") {
        authError.innerText = data.message;
        alert(data.message);
    }
    else if (data.type === "msg") {
        alert(data.message);
    }
    else if (data.type === "registered") {
        myUsername = data.username;
        localStorage.setItem('tcg_username', myUsername);
        localStorage.setItem('tcg_password', data.password);

        authOverlay.classList.add('hidden');

        if (myUsername === "Admin" || myUsername === "PlayTester") {
            adminPanel.classList.remove('hidden');
            if (myUsername === "PlayTester") {
                spawnAdminBtn.style.display = 'none';
            }
        }

        // Recover state
        if (data.inventory) INVENTORY = data.inventory;

        // Restore 5 deck slots
        if (data.decks && Array.isArray(data.decks)) DECKS = data.decks;
        while (DECKS.length < 5) DECKS.push([]);
        if (data.deck_names && Array.isArray(data.deck_names)) DECK_NAMES = data.deck_names;
        while (DECK_NAMES.length < 5) DECK_NAMES.push(`Deck ${DECK_NAMES.length + 1}`);
        ACTIVE_SLOT = data.active_deck_idx || 0;
        ACTIVE_DECK = DECKS[ACTIVE_SLOT] || [];
        DECKS[ACTIVE_SLOT] = ACTIVE_DECK;

        POTIONS = data.potions || 0;
        ROLLS = data.rolls ?? 10;

        renderInventory();
        renderDeckTabs();
        renderDeck();
        renderPotions();
        renderRolls();
    }
    else if (data.type === "roll_approved") {
        ROLLS = data.rolls;
        renderRolls();
        ROLLS = data.rolls;
        renderRolls();
        if (window.handlePullResult) window.handlePullResult(data);
    }
    else if (data.type === "rolls_sync") {
        ROLLS = data.rolls;
        renderRolls();
    }
    else if (data.type === "potion_sync") {
        POTIONS = data.potions;
        renderPotions();
    }
    else if (data.type === "potion_consumed") {
        POTIONS = data.potions;
        window.luckActive = true;
        renderPotions();
    }
    else if (data.type === "looting_phase") {
        lootTargetName = data.target;
        selectedLootIds = [];

        lootContainer.innerHTML = '';
        stealCardsBtn.innerText = `STEAL CARD (0/1)`;

        data.cards.forEach(card => {
            const wrapper = document.createElement('div');
            wrapper.style.cursor = "pointer";
            wrapper.innerHTML = generateCardHtmlString(card);

            wrapper.addEventListener('click', () => {
                const found = selectedLootIds.indexOf(card.id);
                if (found > -1) {
                    selectedLootIds.splice(found, 1);
                    wrapper.querySelector('.gacha-card').classList.remove('loot-selected');
                } else {
                    if (selectedLootIds.length >= 1) {
                        // Automatically swap if they click another one
                        const oldWrapper = [...lootContainer.children].find(c => c.querySelector('.loot-selected'));
                        if (oldWrapper) oldWrapper.querySelector('.gacha-card').classList.remove('loot-selected');
                        selectedLootIds = [card.id];
                        wrapper.querySelector('.gacha-card').classList.add('loot-selected');
                    } else {
                        selectedLootIds.push(card.id);
                        wrapper.querySelector('.gacha-card').classList.add('loot-selected');
                    }
                }
                stealCardsBtn.innerText = `STEAL CARD (${selectedLootIds.length}/1)`;
            });
            lootContainer.appendChild(wrapper);
        });

        lootOverlay.classList.remove('hidden');
    }
    else if (data.type === "lobby_update") {
        renderLobby(data.players);
    }
    else if (data.type === "challenged") {
        currentChallenger = data.by;
        challengeText.innerText = `${currentChallenger} has challenged you to a Deck Battle!`;
        challengePopup.classList.remove('hidden');
    }
    else if (data.type === "battle_start") {
        battleOverlay.classList.remove('hidden');
        battleLog.innerHTML = "<p>Battle Started!</p>";
        closeBattleBtn.classList.add('hidden');
    }
    else if (data.type === "battle_sync") {
        renderBattleBoard(data);
    }
    else if (data.type === "block_request") {
        showBlockPopup(data.attacker_name, data.attacker_card, data.my_board);
    }
    else if (data.type === "battle_end") {
        battleLog.innerHTML += `<div style="text-align:center; padding: 20px; font-size:1.5rem; color:var(--legendary); text-shadow: 0 0 10px gold;">${data.winner_text}</div>`;
        battleLog.scrollTop = battleLog.scrollHeight;
        closeBattleBtn.classList.remove('hidden');
    }
    // ---- Trade Handlers ----
    else if (data.type === "trade_invite") {
        const accept = confirm(`🔄 ${data.from} wants to trade cards with you!\n\nAccept?`);
        if (accept) {
            ws.send(JSON.stringify({ action: 'accept_trade', trade_id: data.trade_id }));
        } else {
            ws.send(JSON.stringify({ action: 'decline_trade', trade_id: data.trade_id }));
        }
    }
    else if (data.type === "trade_start") {
        initTrade(data.trade_id, data.partner);
    }
    else if (data.type === "trade_update") {
        tradeState.myOffer = data.my_offer || tradeState.myOffer;
        tradeState.theirOffer = data.their_offer || [];
        tradeState.myLocked = data.im_locked || tradeState.myLocked;
        tradeState.theirLocked = data.they_locked || false;
        tradeState.myConfirmed = data.im_confirmed || tradeState.myConfirmed;
        tradeState.theirConfirmed = data.they_confirmed || false;
        renderTradeUI();
    }
    else if (data.type === "trade_complete") {
        INVENTORY = data.inventory || INVENTORY;
        renderInventory();
        document.getElementById('tradeOverlay').classList.add('hidden');
        tradeState = {
            partner: null, tradeId: null, myOffer: [], theirOffer: [],
            myLocked: false, theirLocked: false, myConfirmed: false, theirConfirmed: false
        };
        alert(`✅ Trade complete! You received ${data.receive.length} card(s).`);
    }
    else if (data.type === "trade_cancelled") {
        document.getElementById('tradeOverlay').classList.add('hidden');
        tradeState = {
            partner: null, tradeId: null, myOffer: [], theirOffer: [],
            myLocked: false, theirLocked: false, myConfirmed: false, theirConfirmed: false
        };
        alert(data.message || 'Trade was cancelled.');
    }
};

closeBattleBtn.addEventListener('click', () => {
    battleOverlay.classList.add('hidden');
});

let battleState = null;
let selectedMyBoardIdx = null;
let actionMenuCardIdx = null;  // Which board card the floating action menu is anchored to
let targetingMode = false;     // True while waiting for user to click an opp card to attack
let blockSelections = [];      // Indices of defender's board cards chosen as blockers

function renderBattleBoard(state) {
    battleState = state;

    // Update Stats
    document.getElementById('oppNameDisplay').innerText = state.opp_name;
    document.getElementById('oppHpDisplay').innerText = state.opp_hp;
    document.getElementById('oppManaDisplay').innerText = state.opp_mana;
    document.getElementById('oppMaxManaDisplay').innerText = state.opp_max_mana;
    document.getElementById('oppHandDisplay').innerText = state.opp_hand_count;

    document.getElementById('myNameDisplay').innerText = state.my_name;
    document.getElementById('myHpDisplay').innerText = state.my_hp;
    document.getElementById('myManaDisplay').innerText = state.my_mana;
    document.getElementById('myMaxManaDisplay').innerText = state.my_max_mana;

    // Turn Indicator
    const turnInd = document.getElementById('turnIndicator');
    const endTurnBtn = document.getElementById('endTurnBtn');
    if (state.turn === state.my_name) {
        turnInd.innerText = "YOUR TURN";
        turnInd.style.color = "#10b981";
        endTurnBtn.disabled = false;
        endTurnBtn.style.opacity = "1";
    } else {
        turnInd.innerText = "OPPONENT'S TURN";
        turnInd.style.color = "#ef4444";
        endTurnBtn.disabled = true;
        endTurnBtn.style.opacity = "0.5";
    }
    // Override if a block is pending — neither player can end their turn yet
    if (state.pending_attack) {
        endTurnBtn.disabled = true;
        endTurnBtn.style.opacity = "0.5";
        if (state.turn === state.my_name) {
            turnInd.innerText = "WAITING: BLOCK PHASE…";
            turnInd.style.color = "#f59e0b";
        }
    }

    // Hand Render — scrollable horizontal strip
    const myHand = document.getElementById('myHand');
    myHand.innerHTML = '';
    state.my_hand.forEach((card, idx) => {
        const usesLeft = card.uses_left !== undefined ? card.uses_left : 2;
        const isExhausted = usesLeft <= 0;
        const effectiveCost = Math.max(1, card.manaCost - 2);
        const canPlay = state.turn === state.my_name && state.my_mana >= effectiveCost && !isExhausted;

        const wrapper = document.createElement('div');
        wrapper.className = 'hand-card-wrapper';
        wrapper.style.opacity = canPlay ? '1' : '0.55';
        wrapper.title = canPlay ? 'Click to inspect & play' : (isExhausted ? 'Exhausted' : `Needs ${effectiveCost} mana`);

        // Rarity colour for the stat line
        const rarityColors = {
            Common: '#a0aec0', Rare: '#3b82f6', Epic: '#8b5cf6',
            Legendary: '#fbbf24', Mystic: '#ff00ff', GodLevel: '#ffffff'
        };
        const rc = rarityColors[card.rarity] || '#e2e8f0';

        wrapper.innerHTML = `
            <div class="hand-mini-card card-${card.rarity} type-${card.type}${isExhausted ? ' exhausted' : ''}">
                <div class="hand-uses-badge${isExhausted ? ' exhausted-badge' : ''}">${isExhausted ? '✗' : usesLeft + '×'}</div>
                <img class="hand-card-img" src="${card.image}" alt="${card.type}">
                <div class="hand-card-rarity-bar c-${card.rarity}">${card.rarity}</div>
                <div class="hand-card-info">
                    <div class="hand-card-name">${card.name}</div>
                    <div class="hand-card-cost">
                        <span style="color:#60a5fa">⚡${effectiveCost}</span>
                        <span style="color:#f87171">⚔️${card.attack}</span>
                        <span style="color:#34d399">♥${card.hp}</span>
                    </div>
                </div>
            </div>
        `;

        // Click → open inspector (works for both your turn and off-turn — you can always look)
        wrapper.addEventListener('click', () => {
            openHandInspector(card, idx, canPlay, state);
        });

        // --- Drag to board ---
        wrapper.draggable = canPlay;
        wrapper.addEventListener('dragstart', (e) => {
            if (!canPlay) { e.preventDefault(); return; }
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', String(idx));
            wrapper.classList.add('dragging');
            document.getElementById('myBoard').classList.add('drop-active');
        });
        wrapper.addEventListener('dragend', () => {
            wrapper.classList.remove('dragging');
            document.getElementById('myBoard').classList.remove('drop-active');
        });

        myHand.appendChild(wrapper);
    });

    // Drop zone on myBoard
    const myBoardEl = document.getElementById('myBoard');
    myBoardEl.ondragover = (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; };
    myBoardEl.ondragleave = () => myBoardEl.classList.remove('drop-active');
    myBoardEl.ondrop = (e) => {
        e.preventDefault();
        myBoardEl.classList.remove('drop-active');
        const idx = parseInt(e.dataTransfer.getData('text/plain'));
        if (!isNaN(idx) && state.turn === state.my_name) {
            ws.send(JSON.stringify({ action: 'play_card', card_index: idx }));
            closeHandInspector();
        }
    };

    // My Board Render
    const myBoard = document.getElementById('myBoard');
    myBoard.innerHTML = '';
    state.my_board.forEach((card, idx) => {
        const wrapper = document.createElement('div');
        wrapper.style.cssText = 'position:relative;flex-shrink:0;cursor:pointer;';

        let outline = '';
        let glow = '';
        let dimmed = '';
        if (targetingMode && selectedMyBoardIdx === idx) {
            outline = 'outline:3px solid #fbbf24;';
            glow = 'box-shadow:0 0 20px #fbbf24,0 0 40px rgba(251,191,36,0.4);';
        } else if (state.turn === state.my_name && !card.has_attacked && !state.pending_attack) {
            outline = 'outline:3px solid #10b981;';
            glow = 'box-shadow:0 0 14px rgba(16,185,129,0.6);';
        } else {
            dimmed = card.has_attacked ? 'opacity:0.55;' : '';
        }

        wrapper.innerHTML = generateBoardCardHtml(card, outline + glow + dimmed);

        wrapper.addEventListener('click', (e) => {
            e.stopPropagation();
            if (state.turn === state.my_name && !card.has_attacked && !state.pending_attack && !targetingMode) {
                showCardActionMenu(idx, card, state, wrapper);
            } else {
                // Secondary click or context: Inspect card stats
                openCardInspector(card, idx, 'BOARD_MY');
            }
        });
        myBoard.appendChild(wrapper);
    });

    // Opp Board Render
    const oppBoard = document.getElementById('oppBoard');
    oppBoard.innerHTML = '';
    state.opp_board.forEach((card, idx) => {
        const wrapper = document.createElement('div');
        wrapper.style.cssText = 'position:relative;flex-shrink:0;';

        let outline = '';
        let glow = '';
        if (targetingMode && selectedMyBoardIdx !== null && state.turn === state.my_name) {
            outline = 'outline:3px solid #ef4444;';
            glow = 'box-shadow:0 0 16px rgba(239,68,68,0.7);cursor:crosshair;';
        }

        wrapper.innerHTML = generateBoardCardHtml(card, outline + glow);

        wrapper.addEventListener('click', (e) => {
            e.stopPropagation();
            if (targetingMode && selectedMyBoardIdx !== null && state.turn === state.my_name) {
                ws.send(JSON.stringify({ action: "attack", my_idx: selectedMyBoardIdx, target_idx: idx }));
                selectedMyBoardIdx = null;
                targetingMode = false;
                hideCardActionMenu();
            } else {
                openCardInspector(card, idx, 'BOARD_OPP');
            }
        });
        oppBoard.appendChild(wrapper);
    });

    // Clicking outside opp board while in targeting mode cancels targeting
    document.getElementById('opponentArea').onclick = (e) => {
        if (e.target.closest('#oppBoard')) return;
        if (targetingMode) {
            selectedMyBoardIdx = null;
            targetingMode = false;
            renderBattleBoard(state);
        }
    };
}

document.getElementById('endTurnBtn').addEventListener('click', () => {
    selectedMyBoardIdx = null;
    targetingMode = false;
    hideCardActionMenu();
    ws.send(JSON.stringify({ action: "end_turn" }));
});

// ─────────────────────────────────────────────────────────────
// COMPACT BOARD CARD — real small dimensions, not a CSS scale hack
// ─────────────────────────────────────────────────────────────
function generateBoardCardHtml(card, extraStyle = '') {
    const rarityColors = {
        Common: '#a0aec0', Rare: '#3b82f6', Epic: '#8b5cf6',
        Legendary: '#fbbf24', Mystic: '#ff00ff', GodLevel: '#ffffff', AdminLevel: '#ef4444'
    };
    const rc = rarityColors[card.rarity] || '#e2e8f0';
    const glow = `0 0 14px ${rc}55`;
    const attackedFade = card.has_attacked ? 'filter:grayscale(40%) brightness(0.75);' : '';
    return `
        <div class="board-card card-${card.rarity}" style="
            width:115px; border-radius:10px; overflow:hidden;
            background:rgba(10,10,22,0.97); border:2px solid ${rc};
            box-shadow:${glow}; font-family:'Outfit',sans-serif;
            display:flex; flex-direction:column; transition:all 0.2s;
            ${attackedFade} ${extraStyle}
        ">
            <img src="${card.image}" style="width:100%;height:80px;object-fit:cover;border-radius:6px 6px 0 0;display:block;">
            <div style="background:rgba(0,0,0,0.4);padding:1px 0;text-align:center;font-size:0.52rem;font-weight:900;letter-spacing:1px;text-transform:uppercase;color:${rc};">${card.rarity}</div>
            <div style="padding:5px 6px;background:rgba(0,0,0,0.3);">
                <div style="font-size:0.68rem;font-weight:800;color:#f1f5f9;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-bottom:4px;">${card.name}</div>
                <div style="display:flex;justify-content:space-between;font-size:0.65rem;font-weight:700;">
                    <span style="color:#f87171;">⚔️${card.attack}</span>
                    <span style="color:#34d399;">♥${card.hp}</span>
                </div>
            </div>
            ${card.has_attacked ? '<div style="background:rgba(239,68,68,0.15);text-align:center;font-size:0.55rem;font-weight:900;color:#f87171;padding:2px 0;letter-spacing:0.5px;">ATTACKED</div>' : ''}
        </div>
    `;
}


// ═══════════════════════════════════════════════════════════
// HAND CARD INSPECTOR — full preview before playing
// ═══════════════════════════════════════════════════════════

let handInspectCardIdx = null;
let handInspectCanPlay = false;
let handInspectBattleState = null;

function openCardInspector(card, idx, source, state = null) {
    handInspectCardIdx = idx;
    // canPlay is only true for cards in HAND during YOUR TURN
    const canPlay = (source === 'HAND' && state && state.turn === state.my_name);
    handInspectCanPlay = canPlay;
    handInspectBattleState = state;

    // Populate right panel
    const rarityColors = {
        Common: '#a0aec0', Rare: '#3b82f6', Epic: '#8b5cf6',
        Legendary: '#fbbf24', Mystic: '#ff00ff', GodLevel: '#ffffff'
    };
    const rc = rarityColors[card.rarity] || '#e2e8f0';

    document.getElementById('handInspectRarity').innerText = card.rarity;
    document.getElementById('handInspectRarity').style.color = rc;
    document.getElementById('handInspectName').innerText = card.name;
    document.getElementById('handInspectName').style.color = rc;
    document.getElementById('handInspectType').innerText = `Class: ${card.type}`;
    const effectiveCost = Math.max(1, card.manaCost - 2);
    document.getElementById('handInspectMana').querySelector('div').innerText = effectiveCost;
    document.getElementById('handInspectAtk').querySelector('div').innerText = card.attack;
    document.getElementById('handInspectHp').querySelector('div').innerText = card.hp;
    document.getElementById('handInspectPassive').innerText = card.ability || '—';
    document.getElementById('handInspectActiveLabel').innerText = `Active Skill  (${card.activeCost} Mana)`;
    document.getElementById('handInspectActive').innerText = card.active || '—';

    // Full card render
    document.getElementById('handInspectCardRender').innerHTML = generateCardHtmlString(card);

    // Play button visibility logic
    const playBtn = document.getElementById('handInspectPlayBtn');
    if (source !== 'HAND') {
        playBtn.style.display = 'none';
    } else {
        playBtn.style.display = 'block';
        if (canPlay) {
            playBtn.disabled = false;
            playBtn.style.opacity = '1';
            playBtn.innerText = '▶ Play Card';
        } else {
            playBtn.disabled = true;
            playBtn.style.opacity = '0.4';
            if (state && state.turn !== state.my_name) {
                playBtn.innerText = "Not your turn";
            } else {
                playBtn.innerText = `Needs ${effectiveCost} mana`;
            }
        }
    }

    document.getElementById('handCardInspector').classList.remove('hidden');
}

function closeHandInspector() {
    document.getElementById('handCardInspector').classList.add('hidden');
    handInspectCardIdx = null;
}

document.getElementById('handInspectPlayBtn').addEventListener('click', () => {
    if (handInspectCardIdx !== null && handInspectCanPlay) {
        ws.send(JSON.stringify({ action: 'play_card', card_index: handInspectCardIdx }));
        closeHandInspector();
    }
});

document.getElementById('handInspectCloseBtn').addEventListener('click', closeHandInspector);

// Close inspector when clicking the dark backdrop
document.getElementById('handCardInspector').addEventListener('click', (e) => {
    if (e.target === document.getElementById('handCardInspector')) closeHandInspector();
});

// ═══════════════════════════════════════════════════════════
// CARD ACTION MENU — floating panel shown when clicking a card
// ═══════════════════════════════════════════════════════════

function showCardActionMenu(cardIdx, card, state, wrapperEl) {
    actionMenuCardIdx = cardIdx;
    selectedMyBoardIdx = cardIdx;

    const menu = document.getElementById('cardActionMenu');
    const title = document.getElementById('actionMenuTitle');
    const skillBtn = document.getElementById('actionSkillBtn');

    title.innerText = card.name;

    // Show skill button only when the card can use its skill
    const canUseSkill = !card.has_used_skill && state.my_mana >= card.activeCost;
    if (canUseSkill) {
        skillBtn.style.display = '';
        skillBtn.innerText = `⚡ Use Skill (${card.activeCost}M)`;
    } else {
        skillBtn.style.display = 'none';
    }

    // Position menu near the card without going off screen
    const rect = wrapperEl.getBoundingClientRect();
    const menuW = 220;
    let left = rect.left + rect.width / 2 - menuW / 2;
    let top = rect.top - 10;         // prefer above the card
    if (top < 80) top = rect.bottom + 10;  // fall back to below
    left = Math.max(8, Math.min(left, window.innerWidth - menuW - 8));
    menu.style.left = left + 'px';
    menu.style.top = top + 'px';
    menu.classList.remove('hidden');
}

function hideCardActionMenu() {
    document.getElementById('cardActionMenu').classList.add('hidden');
    actionMenuCardIdx = null;
}

// Clicking anywhere outside the menu dismisses it
document.addEventListener('click', (e) => {
    const menu = document.getElementById('cardActionMenu');
    if (!menu.classList.contains('hidden') && !menu.contains(e.target)) {
        // Only cancel targeting if not already committed
        if (!targetingMode) selectedMyBoardIdx = null;
        hideCardActionMenu();
        if (battleState && !targetingMode) renderBattleBoard(battleState);
    }
});

// ---- Action Menu Button Handlers ----

// "Attack a Card" — enters targeting mode; player clicks an opp card to attack
document.getElementById('actionAttackCardBtn').addEventListener('click', (e) => {
    e.stopPropagation();
    targetingMode = true;
    hideCardActionMenu();
    if (battleState) renderBattleBoard(battleState);
});

// "Attack Player" — declare face attack; sends to server which asks defender to block
document.getElementById('actionAttackPlayerBtn').addEventListener('click', (e) => {
    e.stopPropagation();
    if (selectedMyBoardIdx !== null) {
        ws.send(JSON.stringify({ action: 'declare_face_attack', my_idx: selectedMyBoardIdx }));
    }
    selectedMyBoardIdx = null;
    hideCardActionMenu();
});

// "Use Skill" — fires the card's active skill
document.getElementById('actionSkillBtn').addEventListener('click', (e) => {
    e.stopPropagation();
    if (selectedMyBoardIdx !== null) {
        ws.send(JSON.stringify({ action: 'activate_skill', my_idx: selectedMyBoardIdx }));
    }
    selectedMyBoardIdx = null;
    hideCardActionMenu();
});

document.getElementById('actionInspectBtn').addEventListener('click', (e) => {
    e.stopPropagation();
    if (actionMenuCardIdx !== null && battleState) {
        const card = battleState.my_board[actionMenuCardIdx];
        if (card) openCardInspector(card, actionMenuCardIdx, 'BOARD_MY', battleState);
    }
    hideCardActionMenu();
});

// Cancel — dismisses without action
document.getElementById('actionCancelMenuBtn').addEventListener('click', (e) => {
    e.stopPropagation();
    selectedMyBoardIdx = null;
    hideCardActionMenu();
    if (battleState) renderBattleBoard(battleState);
});

// ═══════════════════════════════════════════════════════════
// BLOCK POPUP — shown to defender when opponent declares face attack
// ═══════════════════════════════════════════════════════════

function showBlockPopup(attackerName, attackerCard, myBoard) {
    blockSelections = [];
    const popup = document.getElementById('blockPopup');
    document.getElementById('blockPopupTitle').innerText = `⚔️ ${attackerName} is Attacking You!`;
    const atkVal = attackerCard ? attackerCard.attack : '?';
    const cardName = attackerCard ? attackerCard.name : 'their card';
    document.getElementById('blockPopupDesc').innerText =
        `${attackerName}'s ${cardName} (ATK: ${atkVal}) is charging at your Face! Pick cards to intercept, or take the damage directly.`;

    const list = document.getElementById('blockCardList');
    list.innerHTML = '';

    if (!myBoard || myBoard.length === 0) {
        list.innerHTML = '<p style="color:#ef4444;font-size:0.9rem;">No cards on your board — you must take the hit!</p>';
    } else {
        myBoard.forEach((card, idx) => {
            const wrapper = document.createElement('div');
            wrapper.style.cssText = 'cursor:pointer;transition:all 0.2s;border-radius:10px;padding:3px;';
            wrapper.innerHTML = `
                <div class="block-mini-card" style="background:rgba(18,18,38,0.96);border:2px solid rgba(255,255,255,0.1);border-radius:9px;padding:10px;text-align:center;min-width:82px;max-width:112px;transition:all 0.18s;">
                    <img src="${card.image}" style="width:58px;height:58px;object-fit:cover;border-radius:6px;display:block;margin:0 auto 6px;">
                    <div style="color:#e2e8f0;font-size:0.72rem;font-weight:700;margin-bottom:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${card.name}</div>
                    <div style="color:#94a3b8;font-size:0.68rem;">⚔️${card.attack} ♥${card.hp}</div>
                </div>
            `;
            wrapper.addEventListener('click', () => {
                const found = blockSelections.indexOf(idx);
                const miniCard = wrapper.querySelector('.block-mini-card');
                if (found > -1) {
                    blockSelections.splice(found, 1);
                    miniCard.style.outline = '';
                    miniCard.style.boxShadow = '';
                    miniCard.style.borderColor = 'rgba(255,255,255,0.1)';
                } else {
                    blockSelections.push(idx);
                    miniCard.style.outline = '3px solid #10b981';
                    miniCard.style.boxShadow = '0 0 18px rgba(16,185,129,0.7)';
                    miniCard.style.borderColor = '#10b981';
                }
            });
            list.appendChild(wrapper);
        });
    }
    popup.classList.remove('hidden');
}

document.getElementById('dontBlockBtn').addEventListener('click', () => {
    ws.send(JSON.stringify({ action: 'submit_block', blocker_indices: [] }));
    document.getElementById('blockPopup').classList.add('hidden');
    blockSelections = [];
});

document.getElementById('confirmBlockBtn').addEventListener('click', () => {
    ws.send(JSON.stringify({ action: 'submit_block', blocker_indices: [...blockSelections] }));
    document.getElementById('blockPopup').classList.add('hidden');
    blockSelections = [];
});

// --- CHALLENGE ACTIONS ---
acceptChallengeBtn.addEventListener('click', () => {
    ws.send(JSON.stringify({ action: "accept_challenge", by: currentChallenger }));
    challengePopup.classList.add('hidden');
});

declineChallengeBtn.addEventListener('click', () => {
    challengePopup.classList.add('hidden');
});

function renderLobby(players) {
    onlinePlayersList.innerHTML = '';

    players.forEach(p => {
        if (p.username === myUsername) return; // don't list self

        const item = document.createElement('div');
        item.className = 'inv-item';

        const status = p.status || (p.deck_ready ? "Waiting" : "Building Deck");
        const statusColor = status === "In Battle" ? "#f59e0b" : (p.deck_ready ? "#10b981" : "#f87171");

        const ipDisplay = p.ip ? ` <span style="font-size:0.75rem; color:#94a3b8;">(${p.ip})</span>` : '';
        item.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:center;">
                <strong>${p.username}</strong>${ipDisplay}
                <span class="lobby-status-tag" style="background:${statusColor}22; border:1px solid ${statusColor}77; color:${statusColor};">
                    ${status}
                </span>
            </div>
        `;

        if (p.deck_ready) {
            item.style.borderColor = status === "In Battle" ? "#f59e0b" : '#10b981';
            item.style.cursor = 'pointer';
            item.addEventListener('click', () => {
                if (status === "In Battle") {
                    alert(`${p.username} is currently in a battle. Please wait!`);
                } else {
                    showPlayerActions(p.username);
                }
            });
        } else {
            item.style.borderColor = '#475569';
            item.style.opacity = '0.5';
            item.style.cursor = 'not-allowed';
            item.addEventListener('click', () => {
                alert("This player does not have a 10-card deck yet!");
            });
        }
        onlinePlayersList.appendChild(item);
    });
}

// --- DECK BUILDING ---
// Exposed for gacha.js to call after pulling
window.updateInventoryUI = function () {
    renderInventory();
};

function generateCardHtmlString(cardData) {
    // Re-uses the layout from gacha.js renderCard
    return `
        <div class="gacha-card card-${cardData.rarity} type-${cardData.type}" style="margin: 0; box-shadow: 0 0 20px rgba(0,0,0,0.5);">
            <div class="card-content">
                <div class="card-rarity">${cardData.rarity}</div>
                <div class="card-image-placeholder img-filter-${cardData.rarity}" style="background-image: url('${cardData.image}'); background-size: cover; background-position: center; border:none;"></div>
                <h3 class="card-name">${cardData.name}</h3>
                <p class="card-desc">
                    <strong style="color:var(--text-primary)">Class:</strong> ${cardData.type}<br/>
                    <strong style="color:var(--text-primary)">Cost:</strong> ${Math.max(1, cardData.manaCost - 2)} Mana<br/>
                    <strong style="color:var(--text-primary)">Passive:</strong> ${cardData.ability}<br/>
                    <strong style="color:var(--text-primary)">Active (${cardData.activeCost} Mana):</strong> ${cardData.active}
                </p>
                <div class="card-stats">
                    <span class="stat-val atk">⚔️ ATK: ${cardData.attack}</span>
                    <span class="stat-val def">♥️ HP: ${cardData.hp}</span>
                </div>
            </div>
        </div>
    `;
}

function openInspector(card, idx, source) {
    currentlyInspectedCardIdx = idx;
    currentlyInspectedSource = source;

    inspectTitle.innerText = source === 'INVENTORY' ? "Inventory Card" : "Deck Card";
    inspectEquipBtn.innerText = source === 'INVENTORY' ? "MOVE TO DECK" : "REMOVE FROM DECK";
    inspectCardRender.innerHTML = generateCardHtmlString(card);

    const upgradeBtn = document.getElementById('inspectUpgradeBtn');
    if (source === 'INVENTORY') {
        const dupes = INVENTORY.filter(c => c.name === card.name);
        upgradeBtn.classList.remove('hidden');
        if (dupes.length >= 10) {
            upgradeBtn.disabled = false;
            upgradeBtn.innerText = `UPGRADE (${dupes.length}/10)`;
            upgradeBtn.style.opacity = '1.0';
        } else {
            upgradeBtn.disabled = true;
            upgradeBtn.innerText = `UPGRADE (${dupes.length}/10)`;
            upgradeBtn.style.opacity = '0.5';
        }
    } else {
        upgradeBtn.classList.add('hidden');
    }

    cardInspectOverlay.classList.remove('hidden');
}

document.getElementById('inspectUpgradeBtn').addEventListener('click', () => {
    if (currentlyInspectedSource !== 'INVENTORY') return;
    const card = INVENTORY[currentlyInspectedCardIdx];
    const dupes = INVENTORY.filter(c => c.name === card.name);
    if (dupes.length >= 10) {
        let removed = 0;
        for (let i = INVENTORY.length - 1; i >= 0; i--) {
            if (INVENTORY[i].name === card.name && removed < 10) {
                INVENTORY.splice(i, 1);
                removed++;
            }
        }

        const upgradedCard = JSON.parse(JSON.stringify(card));
        upgradedCard.name = upgradedCard.name + " +1";
        upgradedCard.attack = Math.floor(upgradedCard.attack * 1.5);
        upgradedCard.maxHp = Math.floor(upgradedCard.maxHp * 1.5);
        upgradedCard.hp = upgradedCard.maxHp;

        INVENTORY.push(upgradedCard);
        cardInspectOverlay.classList.add('hidden');
        renderInventory();
        ws.send(JSON.stringify({ action: "update_inventory", inventory: INVENTORY }));
        alert(`Successfully upgraded to ${upgradedCard.name}!`);
    }
});

function renderPotions() {
    potionCount.innerText = POTIONS;
    if (window.luckActive) {
        luckActiveIndicator.classList.remove('hidden');
    } else {
        luckActiveIndicator.classList.add('hidden');
    }
}

function renderInventory() {
    inventoryList.innerHTML = '';

    INVENTORY.forEach((card, idx) => {
        const item = document.createElement('div');
        item.className = `inv-item ${card.rarity.toLowerCase()}`;

        item.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:center;">
                <span>[${card.rarity}] <strong>${card.name}</strong> <br/><small>ATK: ${card.attack} | HP: ${card.maxHp}</small></span>
            </div>
        `;

        item.addEventListener('click', () => {
            openInspector(card, idx, 'INVENTORY');
        });

        inventoryList.appendChild(item);
    });
}

function renderDeck() {
    deckList.innerHTML = '';
    deckCountVal.innerText = ACTIVE_DECK.length;

    ACTIVE_DECK.forEach((card, idx) => {
        const item = document.createElement('div');
        item.className = `inv-item ${card.rarity.toLowerCase()}`;
        item.innerHTML = `[${card.rarity}] <strong>${card.name}</strong>`;

        item.addEventListener('click', () => {
            openInspector(card, idx, 'DECK');
        });

        deckList.appendChild(item);
    });
}

saveDeckBtn.addEventListener('click', () => {
    if (ACTIVE_DECK.length < 10 && myUsername !== "Admin") {
        alert("Your deck must have at least 10 cards to save!");
        return;
    }
    DECKS[ACTIVE_SLOT] = ACTIVE_DECK;
    ws.send(JSON.stringify({
        action: "save_deck",
        deck: ACTIVE_DECK,
        slot_idx: ACTIVE_SLOT,
        name: DECK_NAMES[ACTIVE_SLOT]
    }));
});

// ---- Multi-Deck Functions ----
function renderDeckTabs() {
    const tabsRow = document.getElementById('deckTabsRow');
    if (!tabsRow) return;
    tabsRow.innerHTML = '';
    for (let i = 0; i < 5; i++) {
        const count = (DECKS[i] || []).length;
        const isActive = i === ACTIVE_SLOT;
        const isReady = count >= 10;
        const btn = document.createElement('button');
        btn.className = 'deck-tab-btn' + (isActive ? ' deck-tab-active' : '');
        btn.innerHTML = `${DECK_NAMES[i]}<br><span style="font-size:0.6rem;color:${isReady ? '#10b981' : '#94a3b8'}">${count}/20</span>`;
        btn.onclick = () => window.switchDeckSlot(i);
        tabsRow.appendChild(btn);
    }
    const nameInput = document.getElementById('deckNameInput');
    if (nameInput) nameInput.value = DECK_NAMES[ACTIVE_SLOT] || '';
}

window.switchDeckSlot = function (slotIdx) {
    DECKS[ACTIVE_SLOT] = ACTIVE_DECK; // persist before switching
    ACTIVE_SLOT = slotIdx;
    ACTIVE_DECK = DECKS[ACTIVE_SLOT] || [];
    DECKS[ACTIVE_SLOT] = ACTIVE_DECK;
    renderDeckTabs();
    renderDeck();
};

window.renameDeck = function () {
    const nameInput = document.getElementById('deckNameInput');
    if (!nameInput) return;
    const newName = nameInput.value.trim();
    if (newName.length > 0) {
        DECK_NAMES[ACTIVE_SLOT] = newName;
        renderDeckTabs();
    }
};

function showDeckSelector(targetUsername) {
    pendingChallengeTarget = targetUsername;
    const list = document.getElementById('deckSelectList');
    if (!list) { ws.send(JSON.stringify({ action: 'challenge', target: targetUsername })); return; }
    list.innerHTML = '';

    let hasAny = false;
    DECKS.forEach((deck, i) => {
        const count = (deck || []).length;
        const isReady = count >= 10;
        if (isReady) hasAny = true;
        const row = document.createElement('div');
        row.style.cssText = `display:flex;justify-content:space-between;align-items:center;padding:12px 16px;border-radius:10px;border:2px solid ${isReady ? 'rgba(16,185,129,0.5)' : 'rgba(255,255,255,0.08)'};background:${isReady ? 'rgba(16,185,129,0.08)' : 'rgba(0,0,0,0.2)'};margin-bottom:4px;`;
        row.innerHTML = `
            <div>
                <div style="font-weight:700;font-size:0.95rem;color:${isReady ? '#fff' : '#64748b'}">${DECK_NAMES[i]}</div>
                <div style="font-size:0.78rem;color:${isReady ? '#10b981' : '#f87171'}">${count} cards — ${isReady ? 'Ready to fight!' : 'Need 10+ cards'}</div>
            </div>
            ${isReady ? `<button class="cta-button" style="background:#10b981;border-color:#059669;padding:8px 18px;font-size:0.8rem;">⚔️ FIGHT</button>` : `<span style="color:#475569;font-size:0.8rem;">Not ready</span>`}
        `;
        if (isReady) {
            row.style.cursor = 'pointer';
            row.addEventListener('click', () => {
                ws.send(JSON.stringify({ action: 'select_battle_deck', slot_idx: i }));
                ws.send(JSON.stringify({ action: 'challenge', target: pendingChallengeTarget }));
                document.getElementById('deckSelectModal').classList.add('hidden');
                pendingChallengeTarget = null;
            });
        }
        list.appendChild(row);
    });

    if (!hasAny) {
        list.innerHTML = `<p style="color:#f87171;text-align:center;padding:20px;">You have no saved decks with 10+ cards yet.<br>Build a deck in the Deck Builder first!</p>`;
    }
    document.getElementById('deckSelectModal').classList.remove('hidden');
}

document.getElementById('cancelChallengeBtn').addEventListener('click', () => {
    document.getElementById('deckSelectModal').classList.add('hidden');
    pendingChallengeTarget = null;
});

// Admin wipe buttons
document.getElementById('wipeDeckBtn').addEventListener('click', () => {
    const t = document.getElementById('wipeTarget').value.trim();
    if (!t) { alert('Enter a target username.'); return; }
    if (confirm(`Wipe ALL deck slots from ${t}? This cannot be undone!`))
        ws.send(JSON.stringify({ action: 'admin_wipe', target: t, wipe_type: 'deck' }));
});
document.getElementById('wipeInvBtn').addEventListener('click', () => {
    const t = document.getElementById('wipeTarget').value.trim();
    if (!t) { alert('Enter a target username.'); return; }
    if (confirm(`Wipe entire inventory of ${t}?`))
        ws.send(JSON.stringify({ action: 'admin_wipe', target: t, wipe_type: 'inventory' }));
});
document.getElementById('wipeBothBtn').addEventListener('click', () => {
    const t = document.getElementById('wipeTarget').value.trim();
    if (!t) { alert('Enter a target username.'); return; }
    if (confirm(`💀 Wipe ALL cards AND all decks from ${t}? Cannot be undone!`))
        ws.send(JSON.stringify({ action: 'admin_wipe', target: t, wipe_type: 'both' }));
});

if (ipBanBtn) {
    ipBanBtn.addEventListener('click', () => {
        const ip = ipBanInput.value.trim();
        if (!ip) { alert("Enter an IP to ban."); return; }
        if (confirm(`PERMANENTLY BAN IP ${ip}?`)) {
            ws.send(JSON.stringify({ action: "admin_ip_ban", ip: ip }));
            ipBanInput.value = "";
        }
    });
}

document.getElementById('wipeTestersBtn').addEventListener('click', () => {
    if (confirm("🔥 WIPE ALL TESTER ACCOUNTS? This will clear inventory and decks for anyone with 'Tester' in their username!")) {
        ws.send(JSON.stringify({ action: 'admin_wipe_testers' }));
    }
});
// ---- Player Action Modal ----
function showPlayerActions(targetUsername) {
    actionModalTarget = targetUsername;
    document.getElementById('actionModalTitle').innerText = `${targetUsername}`;
    document.getElementById('playerActionModal').classList.remove('hidden');
}

document.getElementById('actionBattleBtn').addEventListener('click', () => {
    document.getElementById('playerActionModal').classList.add('hidden');
    showDeckSelector(actionModalTarget);
});

document.getElementById('actionTradeBtn').addEventListener('click', () => {
    document.getElementById('playerActionModal').classList.add('hidden');
    ws.send(JSON.stringify({ action: 'trade_request', target: actionModalTarget }));
    actionModalTarget = null;
});

document.getElementById('actionCancelModal').addEventListener('click', () => {
    document.getElementById('playerActionModal').classList.add('hidden');
    actionModalTarget = null;
});

// ---- Trade UI ----
function initTrade(tradeId, partnerName) {
    tradeState = {
        partner: partnerName, tradeId: tradeId, myOffer: [], theirOffer: [],
        myLocked: false, theirLocked: false, myConfirmed: false, theirConfirmed: false
    };
    document.getElementById('tradePartnerName').innerText = partnerName;
    document.getElementById('confirmTradeBtn').classList.add('hidden');
    document.getElementById('lockInBtn').classList.remove('hidden');
    document.getElementById('lockInBtn').disabled = false;
    document.getElementById('tradeStatus').innerText = '';
    renderTradeUI();
    document.getElementById('tradeOverlay').classList.remove('hidden');
}

function renderTradeUI() {
    // My offer chips
    const myOfferEl = document.getElementById('myTradeOffer');
    myOfferEl.innerHTML = '';
    if (tradeState.myOffer.length === 0) {
        myOfferEl.innerHTML = '<span style="color:#475569;font-size:0.82rem;">Click cards below to add them →</span>';
    } else {
        tradeState.myOffer.forEach((card, i) => {
            const chip = document.createElement('div');
            chip.style.cssText = 'display:inline-flex;align-items:center;gap:5px;background:rgba(16,185,129,0.15);border:1px solid rgba(16,185,129,0.45);border-radius:20px;padding:4px 10px;font-size:0.78rem;cursor:pointer;margin:2px;';
            chip.innerHTML = `<img src="${card.image}" style="width:16px;height:16px;object-fit:cover;border-radius:50%;"> <span style="color:#e2e8f0">${card.name}</span>${!tradeState.myLocked ? ' <span style="color:#ef4444;font-weight:bold;">✕</span>' : ''}`;
            if (!tradeState.myLocked) chip.onclick = () => { tradeState.myOffer.splice(i, 1); renderTradeUI(); };
            myOfferEl.appendChild(chip);
        });
    }

    // Their offer chips
    const theirOfferEl = document.getElementById('theirTradeOffer');
    theirOfferEl.innerHTML = '';
    if (tradeState.theirOffer.length === 0) {
        const msg = tradeState.theirLocked ? 'They offered nothing.' : 'Waiting for them to lock in...';
        theirOfferEl.innerHTML = `<span style="color:#475569;font-size:0.82rem;">${msg}</span>`;
    } else {
        tradeState.theirOffer.forEach(card => {
            const chip = document.createElement('div');
            chip.style.cssText = 'display:inline-flex;align-items:center;gap:5px;background:rgba(59,130,246,0.15);border:1px solid rgba(59,130,246,0.4);border-radius:20px;padding:4px 10px;font-size:0.78rem;margin:2px;';
            chip.innerHTML = `<img src="${card.image}" style="width:16px;height:16px;object-fit:cover;border-radius:50%;"> <span style="color:#e2e8f0">${card.name}</span>`;
            theirOfferEl.appendChild(chip);
        });
    }

    // Inventory picker
    const invList = document.getElementById('tradeInventoryList');
    invList.innerHTML = '';
    if (tradeState.myLocked) {
        invList.innerHTML = '<p style="color:#10b981;text-align:center;padding:10px;">✅ Offer locked. Waiting for partner...</p>';
    } else {
        if (INVENTORY.length === 0) {
            invList.innerHTML = '<p style="color:#f87171;text-align:center;padding:10px;">Your inventory is empty!</p>';
        } else {
            INVENTORY.forEach(card => {
                const inOffer = tradeState.myOffer.some(c => c.id === card.id);
                const row = document.createElement('div');
                row.style.cssText = `display:flex;justify-content:space-between;align-items:center;padding:7px 10px;margin-bottom:3px;border-radius:6px;border-left:3px solid ${inOffer ? '#10b981' : '#334155'};background:${inOffer ? 'rgba(16,185,129,0.1)' : 'rgba(0,0,0,0.25)'};cursor:pointer;transition:all 0.15s;`;
                row.innerHTML = `<span style="font-size:0.82rem;"><span style="color:#94a3b8">[${card.rarity}]</span> <strong style="color:${inOffer ? '#10b981' : '#e2e8f0'}">${card.name}</strong> — ATK:${card.attack} HP:${card.maxHp || card.hp}</span><span style="font-size:0.8rem;font-weight:700;color:${inOffer ? '#10b981' : '#475569'}">${inOffer ? '✓ Added' : '+ Add'}</span>`;
                row.onclick = () => {
                    if (inOffer) { tradeState.myOffer = tradeState.myOffer.filter(c => c.id !== card.id); }
                    else { if (tradeState.myOffer.length >= 5) { alert('Max 5 cards per trade!'); return; } tradeState.myOffer.push(card); }
                    renderTradeUI();
                };
                invList.appendChild(row);
            });
        }
    }

    // Button visibility
    const lockBtn = document.getElementById('lockInBtn');
    const confirmBtn = document.getElementById('confirmTradeBtn');
    if (tradeState.myLocked && tradeState.theirLocked) {
        lockBtn.classList.add('hidden');
        confirmBtn.classList.remove('hidden');
        if (tradeState.myConfirmed) { confirmBtn.disabled = true; confirmBtn.innerText = '⏳ Waiting for partner...'; }
        else { confirmBtn.disabled = false; confirmBtn.innerText = '✅ CONFIRM TRADE'; }
    } else {
        confirmBtn.classList.add('hidden');
        lockBtn.classList.toggle('hidden', tradeState.myLocked);
    }

    // Status line
    const status = document.getElementById('tradeStatus');
    if (tradeState.myLocked && !tradeState.theirLocked) status.innerText = '✅ Offer locked! Waiting for partner...';
    else if (!tradeState.myLocked && tradeState.theirLocked) status.innerText = '⚠️ Partner is ready! Lock your offer to continue.';
    else if (tradeState.myLocked && tradeState.theirLocked) status.innerText = '🤝 Both offers locked — review and confirm!';
    else status.innerText = '';
}

document.getElementById('lockInBtn').addEventListener('click', () => {
    if (tradeState.myOffer.length === 0) { alert('Add at least 1 card to offer!'); return; }
    tradeState.myLocked = true;
    ws.send(JSON.stringify({ action: 'trade_offer', trade_id: tradeState.tradeId, offer: tradeState.myOffer }));
    renderTradeUI();
});

document.getElementById('confirmTradeBtn').addEventListener('click', () => {
    tradeState.myConfirmed = true;
    ws.send(JSON.stringify({ action: 'confirm_trade', trade_id: tradeState.tradeId }));
    renderTradeUI();
});

document.getElementById('cancelTradeBtn').addEventListener('click', () => {
    ws.send(JSON.stringify({ action: 'cancel_trade', trade_id: tradeState.tradeId }));
    document.getElementById('tradeOverlay').classList.add('hidden');
    tradeState = {
        partner: null, tradeId: null, myOffer: [], theirOffer: [],
        myLocked: false, theirLocked: false, myConfirmed: false, theirConfirmed: false
    };
});

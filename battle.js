let slot1Card = null;
let slot2Card = null;

// This function is called from gacha.js whenever a new card is pulled
window.updateInventoryUI = function() {
    const invEl = document.getElementById('inventoryList');
    if (!invEl) return;
    
    // Clear the list
    invEl.innerHTML = '';
    
    // Re-populate from the INVENTORY array in gacha.js
    INVENTORY.forEach((card, index) => {
        const item = document.createElement('div');
        item.className = `inv-item ${card.rarity.toLowerCase()}`;
        item.innerHTML = `<strong>[${card.rarity}]</strong> ${card.name} <br/><small>${card.attack} ATK | ${card.maxHp} HP</small>`;
        
        // Handle clicking to select for battle
        item.addEventListener('click', () => {
            if (!slot1Card) {
                // deeply clone so the battle doesn't permanently kill the card in inventory
                slot1Card = JSON.parse(JSON.stringify(card));
                updateArenaUI();
            } else if (!slot2Card) {
                slot2Card = JSON.parse(JSON.stringify(card));
                updateArenaUI();
            } else {
                // replace slot 2
                slot2Card = JSON.parse(JSON.stringify(card));
                updateArenaUI();
            }
        });
        
        invEl.appendChild(item);
    });
};

function updateArenaUI() {
    const s1 = document.getElementById('slot1');
    const s2 = document.getElementById('slot2');
    
    if (slot1Card) {
        s1.innerHTML = `<img src="${slot1Card.image}" style="width:30px; height:30px; border-radius:5px; margin-right:5px; vertical-align:middle;"> <span style="color:var(--${slot1Card.rarity.toLowerCase()})">${slot1Card.name}</span><br/>[${slot1Card.hp} HP]`;
    } else {
        s1.innerText = 'Select Card 1';
    }
    
    if (slot2Card) {
        s2.innerHTML = `<img src="${slot2Card.image}" style="width:30px; height:30px; border-radius:5px; margin-right:5px; vertical-align:middle;"> <span style="color:var(--${slot2Card.rarity.toLowerCase()})">${slot2Card.name}</span><br/>[${slot2Card.hp} HP]`;
    } else {
        s2.innerText = 'Select Card 2';
    }
}

document.getElementById('fightBtn')?.addEventListener('click', async () => {
    if (!slot1Card || !slot2Card) {
        alert("Please click two cards from your inventory to place them in the Arena!");
        return;
    }
    
    const fightBtn = document.getElementById('fightBtn');
    fightBtn.disabled = true;
    
    const log = document.getElementById('battleLog');
    log.innerHTML = '<h3 style="color:var(--legendary); text-align:center; margin-bottom:10px;">⚔️ THE BATTLE BEGINS ⚔️</h3>';
    
    // Auto-battler loop
    while(slot1Card.hp > 0 && slot2Card.hp > 0) {
        // Slot 1 attacks Slot 2
        slot2Card.hp -= slot1Card.attack;
        log.innerHTML += `<p><strong style="color:var(--${slot1Card.rarity.toLowerCase()})">${slot1Card.name}</strong> attacks for <span style="color:#f87171">${slot1Card.attack}</span> damage.</p>`;
        log.scrollTop = log.scrollHeight;
        updateArenaUI();
        
        await new Promise(r => setTimeout(r, 800)); // Pause for suspense
        
        if (slot2Card.hp <= 0) break;
        
        // Slot 2 attacks Slot 1
        slot1Card.hp -= slot2Card.attack;
        log.innerHTML += `<p><strong style="color:var(--${slot2Card.rarity.toLowerCase()})">${slot2Card.name}</strong> strikes back for <span style="color:#f87171">${slot2Card.attack}</span> damage.</p>`;
        log.scrollTop = log.scrollHeight;
        updateArenaUI();
        
        await new Promise(r => setTimeout(r, 800));
    }
    
    log.innerHTML += '<hr style="border-color: rgba(255,255,255,0.1); margin:10px 0;"/>';
    
    if (slot1Card.hp <= 0 && slot2Card.hp <= 0) {
        log.innerHTML += `<h3 style="text-align:center;">It's a draw! Both perished!</h3>`;
    } else if (slot1Card.hp > 0) {
        log.innerHTML += `<h3 style="text-align:center; color:var(--legendary)">🏆 ${slot1Card.name} WINS! 🏆</h3>`;
    } else {
        log.innerHTML += `<h3 style="text-align:center; color:var(--legendary)">🏆 ${slot2Card.name} WINS! 🏆</h3>`;
    }
    log.scrollTop = log.scrollHeight;
    
    // Clear the arena after battle
    setTimeout(() => {
        slot1Card = null;
        slot2Card = null;
        updateArenaUI();
        fightBtn.disabled = false;
    }, 4000);
});

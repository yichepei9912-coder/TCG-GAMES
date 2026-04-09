// =========================================================================
// 🌟 SECURE GACHA INTERFACE 🌟 
// All generation logic has been moved to the server for anti-cheat.
// =========================================================================

const pullButton = document.getElementById('pullButton');
const loader = document.getElementById('loader');
const cardContainer = document.getElementById('cardContainer');

pullButton.addEventListener('click', async () => {
    if (typeof window.ws !== 'undefined' && window.ws.readyState === WebSocket.OPEN) {
        // Send pull request with luck state
        window.ws.send(JSON.stringify({ 
            action: "pull_cards", 
            luck_active: window.luckActive 
        }));
        
        // Disable UI during round-trip
        cardContainer.innerHTML = '';
        loader.classList.remove('hidden');
        pullButton.disabled = true;
    } else {
        alert("Not connected to server!");
    }
});

// This is called by the WebSocket message handler in client.js
// when 'roll_approved' is received with 'cards' data.
window.handlePullResult = function(data) {
    loader.classList.add('hidden');
    pullButton.disabled = false;
    
    if (!data.cards) return;
    
    data.cards.forEach(cardData => {
        // Update local inventory (maintained in client.js)
        if (typeof window.INVENTORY !== 'undefined') {
            window.INVENTORY.push(cardData);
        }
        renderCard(cardData);
    });

    // Reset luck after pull
    if (window.luckActive) {
        window.luckActive = false;
        if (window.renderPotions) window.renderPotions();
    }

    if (window.renderInventory) window.renderInventory();
};

function renderCard(cardData) {
    const cardEl = document.createElement('div');
    cardEl.className = `gacha-card card-${cardData.rarity} type-${cardData.type}`;

    // Effective Cost for display (matches server logic)
    const effectiveCost = Math.max(1, cardData.manaCost - 2);

    cardEl.innerHTML = `
        <div class="card-content">
            <div class="card-rarity">${cardData.rarity}</div>
            <div class="card-image-placeholder img-filter-${cardData.rarity}">
                <img src="${cardData.image}" alt="${cardData.type}" style="width:100%;height:100%;object-fit:cover;border-radius:6px;display:block;">
            </div>
            <h3 class="card-name">${cardData.name}</h3>
            <p class="card-desc">
                <strong style="color:var(--text-primary)">Class:</strong> ${cardData.type}<br/>
                <strong style="color:var(--text-primary)">Cost:</strong> ${effectiveCost} Mana<br/>
                <strong style="color:var(--text-primary)">Passive:</strong> ${cardData.ability}<br/>
                <strong style="color:var(--text-primary)">Active (${cardData.activeCost} Mana):</strong> ${cardData.active}
            </p>
            <div class="card-stats">
                <span class="stat-val atk">⚔️ ATK: ${cardData.attack}</span>
                <span class="stat-val def">♥️ HP: ${cardData.hp}</span>
            </div>
        </div>
    `;

    cardContainer.appendChild(cardEl);
}

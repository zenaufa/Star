// Star Wishlist - Popup Script

document.addEventListener('DOMContentLoaded', init);

let allItems = [];
let platforms = [];
let currentFilter = 'all';
let searchQuery = '';

async function init() {
    await loadWishlist();
    await loadPlatforms();
    renderFilters();
    renderItems();
    setupEventListeners();
    setupOpenWindowButton();
    setupAddPageButton();
}

function setupOpenWindowButton() {
    const btn = document.getElementById('open-window');
    if (btn) {
        btn.addEventListener('click', () => {
            chrome.tabs.create({ url: chrome.runtime.getURL('popup/popup.html') });
            window.close();
        });
    }
}

async function setupAddPageButton() {
    const btn = document.getElementById('add-page');
    if (!btn) return;

    try {
        // Get current tab
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab || !tab.url || tab.url.startsWith('chrome://') || tab.url.startsWith('chrome-extension://')) {
            return; // Can't add browser pages
        }

        // Check if already wishlisted
        const exists = await chrome.runtime.sendMessage({ action: 'checkExists', url: tab.url });
        if (!exists) {
            btn.style.display = 'flex';
            btn.addEventListener('click', async () => {
                btn.disabled = true;
                // Send message to content script to extract and save
                try {
                    await chrome.tabs.sendMessage(tab.id, { action: 'extractAndSave' });
                } catch (e) {
                    // Content script not loaded, save basic info
                    await chrome.runtime.sendMessage({
                        action: 'addItem',
                        item: {
                            title: tab.title || 'Untitled',
                            url: tab.url,
                            image: tab.favIconUrl || '',
                            price: ''
                        }
                    });
                }
                // Reload wishlist
                await loadWishlist();
                await loadPlatforms();
                renderFilters();
                renderItems();
                btn.style.display = 'none';
            });
        }
    } catch (e) {
        console.error('Error setting up add button:', e);
    }
}

async function loadWishlist() {
    const response = await chrome.runtime.sendMessage({ action: 'getWishlist' });
    allItems = response || [];
    updateCount();
}

async function loadPlatforms() {
    const response = await chrome.runtime.sendMessage({ action: 'getPlatforms' });
    platforms = response || [];
}

function renderFilters() {
    const filtersContainer = document.getElementById('filters');

    // Always show "All" first
    let html = `<button class="filter-btn active" data-filter="all">All</button>`;

    // Add buttons for platforms that have items
    platforms.forEach(platform => {
        html += `<button class="filter-btn" data-filter="${platform.id}">${platform.name} (${platform.count})</button>`;
    });

    filtersContainer.innerHTML = html;
}

function setupEventListeners() {
    // Filter buttons - use event delegation since buttons are dynamic
    document.getElementById('filters').addEventListener('click', (e) => {
        if (e.target.classList.contains('filter-btn')) {
            document.querySelector('.filter-btn.active')?.classList.remove('active');
            e.target.classList.add('active');
            currentFilter = e.target.dataset.filter;
            renderItems();
        }
    });

    // Search input
    const searchInput = document.getElementById('search');
    searchInput.addEventListener('input', (e) => {
        searchQuery = e.target.value.toLowerCase();
        renderItems();
    });
}

function renderItems() {
    const wishlist = document.getElementById('wishlist');
    const emptyState = document.getElementById('empty-state');

    // Filter items
    let filtered = allItems;

    if (currentFilter !== 'all') {
        filtered = filtered.filter(item => item.platform === currentFilter);
    }

    if (searchQuery) {
        filtered = filtered.filter(item =>
            item.title.toLowerCase().includes(searchQuery) ||
            (item.price && item.price.toLowerCase().includes(searchQuery)) ||
            (item.platformName && item.platformName.toLowerCase().includes(searchQuery))
        );
    }

    // Show/hide empty state
    if (filtered.length === 0) {
        wishlist.style.display = 'none';
        emptyState.classList.add('visible');
        return;
    }

    wishlist.style.display = 'flex';
    emptyState.classList.remove('visible');

    // Render cards
    wishlist.innerHTML = filtered.map(item => {
        const createdDate = item.addedAt ? new Date(item.addedAt) : null;
        const dateStr = createdDate ? createdDate.toLocaleDateString('en-US', {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        }) : '';

        return `
    <div class="item-card" data-id="${item.id}" data-url="${item.url}">
      ${item.image
                ? `<img class="item-image" src="${item.image}" alt="${escapeHtml(item.title)}" loading="lazy" onerror="this.classList.add('no-image'); this.outerHTML='<div class=\\'item-image no-image\\'>📦</div>'">`
                : `<div class="item-image no-image">📦</div>`
            }
      <div class="item-info">
        <div class="item-title" title="${escapeHtml(item.title)}">${escapeHtml(item.title)}</div>
        ${item.price ? `<div class="item-price">${escapeHtml(item.price)}</div>` : '<div class="item-price" style="color: #6b7280;">No price</div>'}
        <div class="item-details">
          <span class="item-platform">${escapeHtml(item.platformName || item.platform)}</span>
          ${item.notes ? `<span class="item-notes" title="${escapeHtml(item.notes)}">${escapeHtml(item.notes)}</span>` : ''}
          ${dateStr ? `<span class="item-date">${dateStr}</span>` : ''}
        </div>
        <div class="item-actions">
          <button class="item-edit" title="Edit item">
            <svg viewBox="0 0 20 20" width="14" height="14" fill="currentColor">
              <path d="M17.414 2.586a2 2 0 0 0-2.828 0L7 10.172V13h2.828l7.586-7.586a2 2 0 0 0 0-2.828zM4 4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4h-2v4H4V6h4V4H4z"/>
            </svg>
          </button>
          <button class="item-delete" title="Remove from wishlist">
            <svg viewBox="0 0 20 20" width="14" height="14" fill="currentColor">
              <path d="M8.5 4h3a1.5 1.5 0 0 0-3 0Zm-1 0a2.5 2.5 0 0 1 5 0h5a.5.5 0 0 1 0 1h-1.05l-1.2 10.34A3 3 0 0 1 12.27 18H7.73a3 3 0 0 1-2.98-2.66L3.55 5H2.5a.5.5 0 0 1 0-1h5Z"/>
            </svg>
          </button>
        </div>
      </div>
    </div>
  `;
    }).join('');

    // Add click handlers
    wishlist.querySelectorAll('.item-card').forEach(card => {
        card.addEventListener('click', (e) => {
            if (e.target.closest('.item-delete')) {
                e.stopPropagation();
                deleteItem(card.dataset.id);
            } else if (e.target.closest('.item-edit')) {
                e.stopPropagation();
                editItem(card.dataset.id);
            } else {
                openItem(card.dataset.url);
            }
        });
    });
}

async function deleteItem(id) {
    const result = await chrome.runtime.sendMessage({ action: 'removeItem', id });
    if (result.success) {
        allItems = allItems.filter(item => item.id !== id);
        // Reload platforms to update counts
        await loadPlatforms();
        renderFilters();

        // If current filter no longer has items, switch to all
        const currentPlatform = platforms.find(p => p.id === currentFilter);
        if (currentFilter !== 'all' && !currentPlatform) {
            currentFilter = 'all';
        }

        renderItems();
        updateCount();

        // Re-activate current filter button
        document.querySelector(`.filter-btn[data-filter="${currentFilter}"]`)?.classList.add('active');
    }
}

async function editItem(id) {
    const item = allItems.find(i => i.id === id);
    if (!item) return;

    // Create modal overlay
    const overlay = document.createElement('div');
    overlay.className = 'edit-modal-overlay';
    overlay.innerHTML = `
        <div class="edit-modal">
            <h3>Edit Item</h3>
            <div class="edit-field">
                <label>Title</label>
                <input type="text" id="edit-title" value="${escapeHtml(item.title || '')}">
            </div>
            <div class="edit-field">
                <label>Price</label>
                <input type="text" id="edit-price" value="${escapeHtml(item.price || '')}">
            </div>
            <div class="edit-field">
                <label>Notes</label>
                <input type="text" id="edit-notes" value="${escapeHtml(item.notes || '')}">
            </div>
            <div class="edit-actions">
                <button class="edit-btn cancel" id="edit-cancel">Cancel</button>
                <button class="edit-btn save" id="edit-save">Save</button>
            </div>
        </div>
    `;

    document.body.appendChild(overlay);

    // Handle cancel
    overlay.querySelector('#edit-cancel').addEventListener('click', () => {
        overlay.remove();
    });

    // Handle save
    overlay.querySelector('#edit-save').addEventListener('click', async () => {
        const newTitle = overlay.querySelector('#edit-title').value.trim();
        const newPrice = overlay.querySelector('#edit-price').value.trim();
        const newNotes = overlay.querySelector('#edit-notes').value.trim();

        const result = await chrome.runtime.sendMessage({
            action: 'updateItem',
            id,
            updates: {
                title: newTitle || item.title,
                price: newPrice,
                notes: newNotes
            }
        });

        if (result.success) {
            // Update local data
            const index = allItems.findIndex(i => i.id === id);
            if (index !== -1) {
                allItems[index] = { ...allItems[index], title: newTitle || item.title, price: newPrice, notes: newNotes };
            }
            renderItems();
        }

        overlay.remove();
    });

    // Close on overlay click
    overlay.addEventListener('click', (e) => {
        if (e.target === overlay) {
            overlay.remove();
        }
    });
}

function openItem(url) {
    chrome.tabs.create({ url });
}

function updateCount() {
    document.getElementById('item-count').textContent = allItems.length;
}

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text || '';
    return div.innerHTML;
}

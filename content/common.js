// Star Wishlist - Common Content Script Utilities

// ============================================
// CONFIGURATION
// ============================================
const CONFIG = {
    // UI timing
    TOAST_DURATION: 3000,           // ms - how long toast notifications stay visible
    POPUP_AUTO_CLOSE: 5000,         // ms - auto-close save popup after this duration
    ANIMATION_DURATION: 300         // ms - slide out animation duration
};

const UW = {
    // Send message to background script
    sendMessage(action, data = {}) {
        return new Promise((resolve) => {
            chrome.runtime.sendMessage({ action, ...data }, resolve);
        });
    },

    // Show toast notification
    showToast(message, type = 'success') {
        const existing = document.querySelector('.uw-toast');
        if (existing) existing.remove();

        const toast = document.createElement('div');
        toast.className = `uw-toast uw-${type}`;
        toast.innerHTML = `
      ${type === 'success' ? '✓' : type === 'error' ? '✕' : 'ℹ'}
      <span>${message}</span>
    `;
        document.body.appendChild(toast);

        setTimeout(() => {
            toast.style.animation = 'uw-slideOut 0.3s ease forwards';
            setTimeout(() => toast.remove(), CONFIG.ANIMATION_DURATION);
        }, CONFIG.TOAST_DURATION);
    },

    // Show save confirmation popup
    showSavePopup(item) {
        const existing = document.querySelector('.uw-save-popup');
        if (existing) existing.remove();

        const popup = document.createElement('div');
        popup.className = 'uw-save-popup';
        popup.innerHTML = `
      <div class="uw-save-popup-header">
        <div class="uw-save-popup-title">
          <div class="uw-save-popup-icon">
            <svg viewBox="0 0 24 24"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>
          </div>
          <span>Saved!</span>
        </div>
        <button class="uw-save-popup-close" id="uw-popup-close">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>
        </button>
      </div>
      <div class="uw-save-popup-product">
        ${item.image
                ? `<img class="uw-save-popup-image" src="${item.image}" alt="Product">`
                : `<div class="uw-save-popup-image no-image">📦</div>`
            }
        <div class="uw-save-popup-info">
          <div class="uw-save-popup-name">${UW.escapeHtml(item.title || 'Untitled')}</div>
          <div class="uw-save-popup-store">${UW.escapeHtml(item.platformName || item.platform || 'Website')}</div>
          ${item.price ? `<div class="uw-save-popup-price">${UW.escapeHtml(item.price)}</div>` : ''}
        </div>
      </div>
      <div class="uw-save-popup-notes">
        <textarea id="uw-notes" placeholder="Notes: e.g. size, color, etc..."></textarea>
      </div>
      <div class="uw-save-popup-action">
        <button class="uw-save-popup-btn" id="uw-goto-list">
          Go to Wishlist
          <svg viewBox="0 0 24 24"><path d="M10 6L8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z"/></svg>
        </button>
      </div>
      <div class="uw-save-popup-progress"></div>
    `;

        document.body.appendChild(popup);

        // Close button
        popup.querySelector('#uw-popup-close').onclick = () => {
            popup.style.animation = 'uw-popOut 0.3s ease forwards';
            setTimeout(() => popup.remove(), CONFIG.ANIMATION_DURATION);
        };

        // Go to wishlist
        popup.querySelector('#uw-goto-list').onclick = () => {
            chrome.runtime.sendMessage({ action: 'openWishlist' });
            popup.remove();
        };

        // Save notes when changed
        const notesInput = popup.querySelector('#uw-notes');
        notesInput.addEventListener('blur', () => {
            if (notesInput.value.trim()) {
                UW.sendMessage('updateItemNotes', { id: item.id, notes: notesInput.value.trim() });
            }
        });

        // Auto-close after configured duration
        setTimeout(() => {
            if (document.body.contains(popup)) {
                popup.style.animation = 'uw-popOut 0.3s ease forwards';
                setTimeout(() => popup.remove(), CONFIG.ANIMATION_DURATION);
            }
        }, CONFIG.POPUP_AUTO_CLOSE);
    },

    // Escape HTML
    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text || '';
        return div.innerHTML;
    },

    // Show edit modal for manual input
    showEditModal(prefilled = {}) {
        return new Promise((resolve) => {
            const overlay = document.createElement('div');
            overlay.className = 'uw-modal-overlay';

            overlay.innerHTML = `
        <div class="uw-modal">
          <h3>Save to Wishlist</h3>
          ${prefilled.image ? `
            <div class="uw-modal-preview">
              <img src="${prefilled.image}" alt="Preview">
            </div>
          ` : ''}
          <div class="uw-modal-field">
            <label>Title</label>
            <input type="text" id="uw-title" value="${prefilled.title || ''}" placeholder="Item name">
          </div>
          <div class="uw-modal-field">
            <label>Price</label>
            <input type="text" id="uw-price" value="${prefilled.price || ''}" placeholder="e.g., Rp 100.000">
          </div>
          <div class="uw-modal-field">
            <label>Image URL</label>
            <input type="text" id="uw-image" value="${prefilled.image || ''}" placeholder="https://...">
          </div>
          <div class="uw-modal-actions">
            <button class="uw-modal-btn uw-secondary" id="uw-cancel">Cancel</button>
            <button class="uw-modal-btn uw-primary" id="uw-save">Save</button>
          </div>
        </div>
      `;

            document.body.appendChild(overlay);

            const cleanup = () => overlay.remove();

            overlay.querySelector('#uw-cancel').onclick = () => {
                cleanup();
                resolve(null);
            };

            overlay.querySelector('#uw-save').onclick = () => {
                const item = {
                    title: overlay.querySelector('#uw-title').value || document.title,
                    price: overlay.querySelector('#uw-price').value || '',
                    image: overlay.querySelector('#uw-image').value || '',
                    url: window.location.href
                };
                cleanup();
                resolve(item);
            };

            overlay.onclick = (e) => {
                if (e.target === overlay) {
                    cleanup();
                    resolve(null);
                }
            };
        });
    },

    // Extract product data
    extractProductData() {
        const data = {
            title: '',
            price: '',
            image: '',
            url: window.location.href
        };

        // Try Open Graph
        const ogTitle = document.querySelector('meta[property="og:title"]');
        const ogImage = document.querySelector('meta[property="og:image"]');
        const ogPrice = document.querySelector('meta[property="product:price:amount"]');

        if (ogTitle) data.title = ogTitle.content;
        if (ogImage) data.image = ogImage.content;
        if (ogPrice) data.price = ogPrice.content;

        // Try JSON-LD
        const jsonLd = document.querySelector('script[type="application/ld+json"]');
        if (jsonLd) {
            try {
                const parsed = JSON.parse(jsonLd.textContent);
                const product = Array.isArray(parsed) ? parsed.find(p => p['@type'] === 'Product') :
                    parsed['@type'] === 'Product' ? parsed : null;

                if (product) {
                    if (!data.title && product.name) data.title = product.name;
                    if (!data.image && product.image) {
                        data.image = Array.isArray(product.image) ? product.image[0] : product.image;
                    }
                    if (!data.price && product.offers) {
                        const offer = Array.isArray(product.offers) ? product.offers[0] : product.offers;
                        if (offer.price) data.price = offer.priceCurrency + ' ' + offer.price;
                    }
                }
            } catch (e) { }
        }

        // Fallback
        if (!data.title) {
            data.title = document.title.split('|')[0].split('-')[0].trim();
        }

        if (!data.image) {
            const mainImg = document.querySelector('[data-testid="product-image"] img, .product-image img, #main-image img, .gallery img');
            if (mainImg && mainImg.src) data.image = mainImg.src;
        }

        if (!data.price) {
            const priceSelectors = [
                '[data-testid="price"]',
                '.price',
                '.product-price',
                '[class*="price"]:not(script):not(style)',
                '[itemprop="price"]',
                '[class*="Price"]'
            ];
            for (const sel of priceSelectors) {
                const el = document.querySelector(sel);
                if (el) {
                    const text = el.textContent.trim();
                    // Capture price as-is, including ranges
                    if (text && text.match(/[\d.,]+/)) {
                        data.price = text;
                        break;
                    }
                }
            }
        }

        return data;
    },

    // Save item - always auto-save without showing edit modal
    async saveItem(data) {
        // Use page title as fallback if no title extracted
        if (!data.title) {
            data.title = document.title.split('|')[0].split('-')[0].trim() || 'Untitled';
        }

        const result = await UW.sendMessage('addItem', { item: data });

        if (result.success) {
            // Show the styled save popup
            UW.showSavePopup(result.item);
            return true;
        } else {
            UW.showToast(result.message || 'Already saved', 'info');
            return false;
        }
    }
};

// Listen for messages from background
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.action === 'ping') {
        sendResponse({ success: true });
        return true;
    }

    if (message.action === 'extractAndSave') {
        (async () => {
            const data = await UW.extractProductData();
            const success = await UW.saveItem(data);
            sendResponse({ success });
        })();
        return true;
    }

    if (message.action === 'showToast') {
        UW.showToast(message.message, message.type || 'info');
        sendResponse({ success: true });
    }
});

window.UW = UW;

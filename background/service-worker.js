// Star Wishlist - Background Service Worker

// ============================================
// CONFIGURATION
// ============================================
const CONFIG = {
  // UI timing
  DOUBLE_CLICK_THRESHOLD: 500,        // ms - time window for double-click detection
  POPUP_RESET_DELAY: 100,             // ms - delay before resetting popup state

  // Storage limits
  MAX_IMAGE_SIZE: 500 * 1024,         // 500KB - max size for base64 image storage
  STORAGE_WARNING_THRESHOLD: 0.8,     // 80% - warn when storage exceeds this ratio

  // Badge styling
  BADGE_COLOR: '#6366f1'              // Indigo color for badge background
};

// Icon paths - use absolute paths from extension root
const ICONS = {
  default: {
    16: '/icons/icon16.png',
    48: '/icons/icon48.png',
    128: '/icons/icon128.png'
  },
  saved: {
    16: '/icons/icon16-saved.png',
    48: '/icons/icon48-saved.png',
    128: '/icons/icon128-saved.png'
  }
};

// Double-click detection
let lastClickTime = 0;
let lastClickTabId = null;

// Initialize on install
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: 'open-wishlist',
    title: 'Open Wishlist',
    contexts: ['all']
  });

  // Initialize storage
  chrome.storage.local.get(['wishlist'], (result) => {
    if (!result.wishlist) {
      chrome.storage.local.set({ wishlist: [] });
    }
  });

  updateBadge();
});

// Handle toolbar icon click - detect double-click vs single-click
chrome.action.onClicked.addListener(async (tab) => {
  const now = Date.now();
  const isDoubleClick = (now - lastClickTime < CONFIG.DOUBLE_CLICK_THRESHOLD) && (lastClickTabId === tab.id);

  lastClickTime = now;
  lastClickTabId = tab.id;

  if (isDoubleClick) {
    // Double-click: Add to wishlist
    if (!tab.url || tab.url.startsWith('chrome://') || tab.url.startsWith('chrome-extension://') || tab.url.startsWith('about:')) {
      return; // Can't save browser pages
    }

    const exists = await checkItemExists(tab.url);
    if (exists) {
      // Already saved - remove it
      await removeFromWishlistByUrl(tab.url);
      await updateIconForTab(tab.id, false);
      try {
        await chrome.tabs.sendMessage(tab.id, { action: 'showToast', message: 'Removed from wishlist', type: 'info' });
      } catch (e) {
        // Content script not available for toast
      }
    } else {
      // Save it
      try {
        await chrome.tabs.sendMessage(tab.id, { action: 'ping' });
      } catch (e) {
        // Inject content scripts
        try {
          await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            files: ['content/common.js', 'content/extractor.js']
          });
          await chrome.scripting.insertCSS({
            target: { tabId: tab.id },
            files: ['content/styles.css']
          });
        } catch (injectError) {
          // Save basic info
          await addToWishlist({
            title: tab.title || 'Untitled',
            url: tab.url,
            image: tab.favIconUrl || '',
            price: ''
          });
          await updateIconForTab(tab.id, true);
          return;
        }
      }
      // Extract and save
      try {
        await chrome.tabs.sendMessage(tab.id, { action: 'extractAndSave' });
      } catch (e) {
        await addToWishlist({
          title: tab.title || 'Untitled',
          url: tab.url,
          image: tab.favIconUrl || '',
          price: ''
        });
        await updateIconForTab(tab.id, true);
      }
    }
    return;
  }

  // Wait to see if it's a double-click
  setTimeout(async () => {
    // If another click happened, don't process single click
    if (Date.now() - lastClickTime < CONFIG.DOUBLE_CLICK_THRESHOLD && lastClickTabId === tab.id) {
      return;
    }

    // Single click: Open popup
    try {
      await chrome.action.setPopup({ popup: 'popup/popup.html' });
      await chrome.action.openPopup();
      setTimeout(() => {
        chrome.action.setPopup({ popup: '' });
      }, CONFIG.POPUP_RESET_DELAY);
    } catch (e) {
      // Fallback to new tab
      chrome.tabs.create({ url: chrome.runtime.getURL('popup/popup.html') });
    }
  }, CONFIG.DOUBLE_CLICK_THRESHOLD);
});

// Handle context menu click
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'open-wishlist') {
    chrome.tabs.create({ url: chrome.runtime.getURL('popup/popup.html') });
  }
});

// Handle tab updates to update icon state
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status === 'complete' && tab.url) {
    const exists = await checkItemExists(tab.url);
    await updateIconForTab(tabId, exists);
  }
});

// Handle tab activation to update icon state
chrome.tabs.onActivated.addListener(async (activeInfo) => {
  try {
    const tab = await chrome.tabs.get(activeInfo.tabId);
    if (tab.url && !tab.url.startsWith('chrome://') && !tab.url.startsWith('chrome-extension://') && !tab.url.startsWith('about:')) {
      const exists = await checkItemExists(tab.url);
      await updateIconForTab(activeInfo.tabId, exists);
    } else {
      // Reset to default icon for non-web pages
      await updateIconForTab(activeInfo.tabId, false);
    }
  } catch (e) {
    // Tab might not be ready yet, try again after a short delay
    setTimeout(async () => {
      try {
        const tab = await chrome.tabs.get(activeInfo.tabId);
        if (tab.url && !tab.url.startsWith('chrome://') && !tab.url.startsWith('chrome-extension://') && !tab.url.startsWith('about:')) {
          const exists = await checkItemExists(tab.url);
          await updateIconForTab(activeInfo.tabId, exists);
        }
      } catch (e2) {
        // Tab not ready for icon update
      }
    }, 100);
  }
});

// Handle messages from content scripts
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'addItem') {
    addToWishlist(message.item).then(async (result) => {
      if (result.success && sender.tab) {
        await updateIconForTab(sender.tab.id, true);
      }
      sendResponse(result);
    });
    return true;
  }

  if (message.action === 'getWishlist') {
    getWishlist().then(sendResponse);
    return true;
  }

  if (message.action === 'removeItem') {
    removeFromWishlist(message.id).then(sendResponse);
    return true;
  }

  if (message.action === 'checkExists') {
    checkItemExists(message.url).then(sendResponse);
    return true;
  }

  if (message.action === 'updateIcon') {
    if (sender.tab) {
      updateIconForTab(sender.tab.id, message.saved);
    }
    sendResponse({ success: true });
    return true;
  }

  if (message.action === 'openWishlist') {
    (async () => {
      try {
        await chrome.action.setPopup({ popup: 'popup/popup.html' });
        await chrome.action.openPopup();
        setTimeout(() => {
          chrome.action.setPopup({ popup: '' });
        }, 100);
      } catch (e) {
        // Fallback to new tab if popup fails
        chrome.tabs.create({ url: chrome.runtime.getURL('popup/popup.html') });
      }
      sendResponse({ success: true });
    })();
    return true;
  }

  if (message.action === 'updateItemNotes') {
    updateItemNotes(message.id, message.notes).then(sendResponse);
    return true;
  }

  if (message.action === 'updateItem') {
    updateItem(message.id, message.updates).then(sendResponse);
    return true;
  }

  if (message.action === 'getPlatforms') {
    getPlatformsWithItems().then(sendResponse);
    return true;
  }
});

// Update icon for specific tab
async function updateIconForTab(tabId, isSaved) {
  try {
    const icons = isSaved ? ICONS.saved : ICONS.default;
    await chrome.action.setIcon({ tabId, path: icons });
    await chrome.action.setTitle({
      tabId,
      title: isSaved ? 'Remove from Wishlist (double-click for list)' : 'Add to Wishlist (double-click for list)'
    });
  } catch (e) {
    // Icon update failed (tab may be closed)
  }
}

// Add item to wishlist
async function addToWishlist(item) {
  try {
    const result = await chrome.storage.local.get(['wishlist']);
    const wishlist = result.wishlist || [];

    // Normalize URL to strip tracking parameters for comparison
    const normalizedItemUrl = normalizeUrl(item.url);
    const exists = wishlist.some(i => normalizeUrl(i.url) === normalizedItemUrl);
    if (exists) {
      return { success: false, message: 'Item already in wishlist' };
    }

    // Convert image to Base64 for permanent storage
    let storedImage = item.image;
    if (item.image && !item.image.startsWith('data:')) {
      storedImage = await imageUrlToBase64(item.image);
    }

    const platform = detectPlatform(item.url);
    const newItem = {
      id: Date.now().toString(),
      ...item,
      url: normalizedItemUrl, // Store normalized URL
      originalUrl: item.url,  // Keep original for reference
      image: storedImage,     // Store Base64 image
      addedAt: new Date().toISOString(),
      platform: platform.id,
      platformName: platform.name
    };

    wishlist.unshift(newItem);
    await chrome.storage.local.set({ wishlist });
    updateBadge();

    return { success: true, item: newItem };
  } catch (error) {
    return { success: false, message: error.message };
  }
}

// Get all wishlist items
async function getWishlist() {
  const result = await chrome.storage.local.get(['wishlist']);
  return result.wishlist || [];
}

// Get unique platforms that have items
async function getPlatformsWithItems() {
  const wishlist = await getWishlist();
  const platforms = {};

  wishlist.forEach(item => {
    const id = item.platform || 'other';
    const name = item.platformName || item.platform || 'Other';
    if (!platforms[id]) {
      platforms[id] = { id, name, count: 0 };
    }
    platforms[id].count++;
  });

  return Object.values(platforms).sort((a, b) => b.count - a.count);
}

// Update item notes
async function updateItemNotes(id, notes) {
  try {
    const result = await chrome.storage.local.get(['wishlist']);
    const wishlist = result.wishlist || [];
    const item = wishlist.find(i => i.id === id);
    if (item) {
      item.notes = notes;
      await chrome.storage.local.set({ wishlist });
      return { success: true };
    }
    return { success: false, message: 'Item not found' };
  } catch (error) {
    return { success: false, message: error.message };
  }
}

// Update item with multiple fields
async function updateItem(id, updates) {
  try {
    const result = await chrome.storage.local.get(['wishlist']);
    const wishlist = result.wishlist || [];
    const item = wishlist.find(i => i.id === id);
    if (item) {
      Object.assign(item, updates);
      await chrome.storage.local.set({ wishlist });
      return { success: true, item };
    }
    return { success: false, message: 'Item not found' };
  } catch (error) {
    return { success: false, message: error.message };
  }
}

// Remove item by ID
async function removeFromWishlist(id) {
  try {
    const result = await chrome.storage.local.get(['wishlist']);
    const wishlist = result.wishlist || [];
    const filtered = wishlist.filter(item => item.id !== id);
    await chrome.storage.local.set({ wishlist: filtered });
    updateBadge();
    return { success: true };
  } catch (error) {
    return { success: false, message: error.message };
  }
}

// Remove item by URL (uses normalized URL for matching)
async function removeFromWishlistByUrl(url) {
  try {
    const result = await chrome.storage.local.get(['wishlist']);
    const wishlist = result.wishlist || [];
    const normalizedUrl = normalizeUrl(url);
    const filtered = wishlist.filter(item => normalizeUrl(item.url) !== normalizedUrl);
    await chrome.storage.local.set({ wishlist: filtered });
    updateBadge();
    return { success: true };
  } catch (error) {
    return { success: false, message: error.message };
  }
}

// Tracking parameters to strip from URLs
const TRACKING_PARAMS = [
  // UTM parameters
  'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'utm_id',
  // Social media tracking
  'fbclid', 'gclid', 'gclsrc', 'dclid', 'msclkid', 'twclid', 'li_fat_id',
  // Analytics/affiliate
  'ref', 'ref_', 'referrer', 'source', 'mc_cid', 'mc_eid', 'yclid', '_ga',
  // Platform-specific
  'spm', 'scm', 'pvid', 'algo_pvid', 'algo_expid', 'btsid', 'ws_ab_test',
  'search', 'src', 'src_module', 'from', 'frompage', 'srccheck', 'tracelog',
  'extinfo', 'share_crt_v', 'is_b2b', 'un', 'share',
  // E-commerce platforms
  '_branch_match_id', 'affiliate_id', 'campaign', 'epik', 'igsh', 'promo'
];

// Normalize URL for comparison (removes trailing slashes, tracking params)
function normalizeUrl(url) {
  try {
    const parsed = new URL(url);

    // Remove trailing slash from pathname (except for root)
    if (parsed.pathname !== '/' && parsed.pathname.endsWith('/')) {
      parsed.pathname = parsed.pathname.slice(0, -1);
    }

    // Remove tracking parameters
    const params = parsed.searchParams;
    const paramsToDelete = [];

    for (const [key] of params) {
      const lowerKey = key.toLowerCase();
      // Check exact match or prefix match for utm_*
      if (TRACKING_PARAMS.includes(lowerKey) ||
        lowerKey.startsWith('utm_') ||
        lowerKey.startsWith('_')) {
        paramsToDelete.push(key);
      }
    }

    paramsToDelete.forEach(key => params.delete(key));

    // Sort remaining parameters for consistent comparison
    const sortedParams = new URLSearchParams([...params].sort());
    parsed.search = sortedParams.toString() ? '?' + sortedParams.toString() : '';

    return parsed.href;
  } catch (e) {
    return url;
  }
}

// Convert image URL to Base64 for permanent storage
async function imageUrlToBase64(imageUrl) {
  if (!imageUrl || imageUrl.startsWith('data:')) {
    return imageUrl; // Already base64 or empty
  }

  try {
    const response = await fetch(imageUrl, {
      mode: 'cors',
      credentials: 'omit',
      headers: {
        'Accept': 'image/*'
      }
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const blob = await response.blob();

    // Check size - limit based on CONFIG to avoid storage issues
    if (blob.size > CONFIG.MAX_IMAGE_SIZE) {
      return imageUrl;
    }

    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result);
      reader.onerror = () => resolve(imageUrl); // Fallback to URL on error
      reader.readAsDataURL(blob);
    });
  } catch (error) {
    return imageUrl; // Fallback to original URL
  }
}

async function checkItemExists(url) {
  const result = await chrome.storage.local.get(['wishlist']);
  const wishlist = result.wishlist || [];
  const normalizedUrl = normalizeUrl(url);
  return wishlist.some(item => normalizeUrl(item.url) === normalizedUrl);
}

// Detect platform with friendly name
function detectPlatform(url) {
  if (!url) return { id: 'other', name: 'Other' };

  // Known platforms with specific names
  if (url.includes('facebook.com/marketplace')) {
    return { id: 'facebook', name: 'FB Marketplace' };
  }
  if (url.includes('shopee.co.id') || url.includes('shopee.com')) {
    return { id: 'shopee', name: 'Shopee' };
  }
  if (url.includes('tokopedia.com')) {
    return { id: 'tokopedia', name: 'Tokopedia' };
  }
  if (url.includes('lazada.')) {
    return { id: 'lazada', name: 'Lazada' };
  }
  if (url.includes('bukalapak.com')) {
    return { id: 'bukalapak', name: 'Bukalapak' };
  }
  if (url.includes('blibli.com')) {
    return { id: 'blibli', name: 'Blibli' };
  }
  if (url.includes('amazon.')) {
    return { id: 'amazon', name: 'Amazon' };
  }
  if (url.includes('ebay.')) {
    return { id: 'ebay', name: 'eBay' };
  }
  if (url.includes('aliexpress.')) {
    return { id: 'aliexpress', name: 'AliExpress' };
  }

  // Extract domain name for unknown sites
  try {
    const hostname = new URL(url).hostname.replace('www.', '');
    const parts = hostname.split('.');
    // Get the main domain name (e.g., "example" from "example.com")
    const domainName = parts.length >= 2 ? parts[parts.length - 2] : parts[0];
    // Capitalize first letter
    const name = domainName.charAt(0).toUpperCase() + domainName.slice(1);
    return { id: domainName.toLowerCase(), name };
  } catch {
    return { id: 'other', name: 'Other' };
  }
}

// Update badge
async function updateBadge() {
  const wishlist = await getWishlist();
  const count = wishlist.length;
  chrome.action.setBadgeText({ text: count > 0 ? count.toString() : '' });
  chrome.action.setBadgeBackgroundColor({ color: CONFIG.BADGE_COLOR });
}

// Star Wishlist - Config-Driven Product Extractor
// This module reads platform configs and extracts product data accordingly

(function () {
    // Platform configurations (loaded from JSON files)
    const PLATFORM_CONFIGS = {};

    // Load platform config for current page
    async function loadPlatformConfig() {
        const url = window.location.href;

        // Determine which platform config to load based on URL
        const platformFiles = [
            { file: 'fb-marketplace.config.json', pattern: /facebook\.com\/marketplace/ },
            { file: 'shopee.config.json', pattern: /shopee\.(co\.id|com)/ },
            { file: 'tokopedia.config.json', pattern: /tokopedia\.com/ }
        ];

        for (const platform of platformFiles) {
            if (platform.pattern.test(url)) {
                try {
                    const configUrl = chrome.runtime.getURL(`platforms/${platform.file}`);
                    const response = await fetch(configUrl);
                    if (response.ok) {
                        return await response.json();
                    }
                } catch (e) {
                    // Could not load platform config
                }
            }
        }

        return null; // No platform-specific config, use universal extraction
    }

    // Extract text using array of selectors (first match wins)
    function extractBySelectors(selectors, attribute = 'textContent') {
        if (!selectors || !Array.isArray(selectors)) return '';

        for (const selector of selectors) {
            try {
                const el = document.querySelector(selector);
                if (el) {
                    if (attribute === 'textContent') {
                        const text = el.textContent?.trim();
                        if (text) return text;
                    } else if (attribute === 'src') {
                        const src = el.src || el.dataset?.src;
                        if (src) return src;
                    } else {
                        const value = el.getAttribute(attribute);
                        if (value) return value;
                    }
                }
            } catch (e) {
                // Invalid selector, skip
            }
        }
        return '';
    }

    // Extract price with regex matching
    function extractPrice(selectors, priceRegex, pricePrefix = '') {
        if (!selectors || !Array.isArray(selectors)) return '';

        for (const selector of selectors) {
            try {
                const els = document.querySelectorAll(selector);
                for (const el of els) {
                    const text = el.textContent?.trim();
                    if (text && priceRegex) {
                        const regex = new RegExp(priceRegex, 'gi');
                        const match = text.match(regex);
                        if (match) {
                            let price = match[0].trim();
                            // Add prefix if needed
                            if (pricePrefix && !price.toLowerCase().startsWith(pricePrefix.toLowerCase())) {
                                price = pricePrefix + price;
                            }
                            return price;
                        }
                    } else if (text && text.match(/[\d.,]+/)) {
                        return text;
                    }
                }
            } catch (e) {
                // Invalid selector, skip
            }
        }
        return '';
    }

    // Extract image from background-image style
    function extractBackgroundImage(selectors, pattern = '') {
        if (!selectors || !Array.isArray(selectors)) return '';

        for (const selector of selectors) {
            try {
                const els = document.querySelectorAll(selector);
                for (const el of els) {
                    const bgImage = el.style.backgroundImage;
                    const match = bgImage.match(/url\(["']?(.*?)["']?\)/);
                    if (match && match[1]) {
                        if (!pattern || match[1].includes(pattern)) {
                            return match[1];
                        }
                    }
                }
            } catch (e) {
                // Invalid selector, skip
            }
        }
        return '';
    }

    // Extract image, filtering out unwanted patterns
    function extractImage(selectors, excludes = []) {
        if (!selectors || !Array.isArray(selectors)) return '';

        for (const selector of selectors) {
            try {
                const el = document.querySelector(selector);
                if (el) {
                    const src = el.src || el.dataset?.src;
                    if (src) {
                        // Check excludes
                        const excluded = excludes.some(ex => src.includes(ex));
                        if (!excluded) return src;
                    }
                }
            } catch (e) {
                // Invalid selector, skip
            }
        }
        return '';
    }

    // Extract from JSON-LD
    function extractFromJsonLd() {
        const data = { title: '', price: '', image: '' };
        const scripts = document.querySelectorAll('script[type="application/ld+json"]');

        for (const script of scripts) {
            try {
                const parsed = JSON.parse(script.textContent);
                const product = Array.isArray(parsed)
                    ? parsed.find(p => p['@type'] === 'Product')
                    : parsed['@type'] === 'Product' ? parsed : null;

                if (product) {
                    if (!data.title && product.name) data.title = product.name;
                    if (!data.image && product.image) {
                        data.image = Array.isArray(product.image) ? product.image[0] : product.image;
                    }
                    if (!data.price && product.offers) {
                        const offer = Array.isArray(product.offers) ? product.offers[0] : product.offers;
                        if (offer.price) {
                            const currency = offer.priceCurrency || 'Rp';
                            data.price = currency === 'IDR' ? 'Rp' + Number(offer.price).toLocaleString('id-ID') :
                                currency + ' ' + offer.price;
                        }
                    }
                }
            } catch (e) {
                // Invalid JSON-LD, skip
            }
        }

        return data;
    }

    // Extract from Open Graph meta tags
    function extractFromOpenGraph() {
        const data = { title: '', price: '', image: '' };

        const ogTitle = document.querySelector('meta[property="og:title"]');
        const ogImage = document.querySelector('meta[property="og:image"]');
        const ogPrice = document.querySelector('meta[property="product:price:amount"]');

        if (ogTitle) data.title = ogTitle.content.split('|')[0].split('-')[0].trim();
        if (ogImage) data.image = ogImage.content;
        if (ogPrice) data.price = ogPrice.content;

        return data;
    }

    // Main extraction function using config
    async function extractWithConfig() {
        const config = await loadPlatformConfig();
        const data = {
            title: '',
            price: '',
            image: '',
            url: window.location.href
        };

        if (config) {
            // Use platform-specific selectors
            data.title = extractBySelectors(config.selectors?.title);
            data.price = extractPrice(
                config.selectors?.price,
                config.priceRegex,
                config.pricePrefix
            );
            data.image = extractImage(
                config.selectors?.image,
                config.imageExcludes || []
            );

            // Try background image if no image found
            if (!data.image && config.selectors?.backgroundImage) {
                data.image = extractBackgroundImage(
                    config.selectors.backgroundImage,
                    config.backgroundImagePattern
                );
            }

            // If price not found via selectors, scan page text for price patterns
            if (!data.price && config.scanPageForPrice && config.priceRegex) {
                const mainContent = document.querySelector('div[role="main"]') || document.body;
                const textContent = mainContent.innerText || mainContent.textContent || '';
                const regex = new RegExp(config.priceRegex, 'gi');
                const matches = textContent.match(regex);
                if (matches && matches.length > 0) {
                    // Take the first occurrence (usually the main price)
                    data.price = matches[0].trim();
                }
            }

            // Apply fallbacks
            if (config.fallbacks) {
                for (const fallback of config.fallbacks) {
                    if (fallback === 'jsonLd') {
                        const jsonLdData = extractFromJsonLd();
                        if (!data.title && jsonLdData.title) data.title = jsonLdData.title;
                        if (!data.price && jsonLdData.price) data.price = jsonLdData.price;
                        if (!data.image && jsonLdData.image) data.image = jsonLdData.image;
                    }
                    if (fallback === 'openGraph') {
                        const ogData = extractFromOpenGraph();
                        if (!data.title && ogData.title) data.title = ogData.title;
                        if (!data.price && ogData.price) data.price = ogData.price;
                        if (!data.image && ogData.image) data.image = ogData.image;
                    }
                }
            }
        }

        // If still missing data, use page title as fallback
        if (!data.title) {
            data.title = document.title.split('|')[0].split('-')[0].trim();
        }

        return data;
    }

    // Override UW.extractProductData if UW exists
    if (typeof UW !== 'undefined') {
        const originalExtract = UW.extractProductData;

        UW.extractProductData = async function () {
            // Try config-based extraction first
            const configData = await extractWithConfig();

            // If we got good data from config, use it
            if (configData.title || configData.price || configData.image) {
                return configData;
            }

            // Otherwise fall back to original universal extraction
            return originalExtract.call(UW);
        };
    }

    // Export for potential external use
    window.StarExtractor = {
        extractWithConfig,
        loadPlatformConfig
    };
})();

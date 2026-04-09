/**
 * WebTarsus AI Action Executor
 * 
 * Receives action commands from the AI backend via WebSocket
 * and executes them in the user's actual Chrome browser.
 * 
 * Actions are executed through Chrome Extension APIs:
 * - chrome.tabs for navigation and tab management
 * - chrome.scripting for injecting click/type/read scripts
 * 
 * This runs as part of the extension's background service worker.
 */

class AIActionExecutor {
    constructor() {
        this.activeTabId = null;
        this.lastScrapeChunks = [];  // Stored chunks from last scrape_page
    }

    /**
     * Execute an action command from the AI backend.
     * @param {object} action - {action: string, params: object}
     * @returns {object} - {success: boolean, result: string, pageInfo?: object}
     */
    async execute(action) {
        const { action: actionType, params } = action;

        try {
            switch (actionType) {
                case 'navigate':
                    return await this.navigate(params.url);
                case 'new_tab':
                    return await this.newTab(params.url);
                case 'click':
                    return await this.click(params.selector);
                case 'type':
                    return await this.type(params.selector, params.text);
                case 'press_key':
                    return await this.pressKey(params.key);
                case 'get_page_info':
                    return await this.getPageInfo();
                case 'scrape_page':
                    return await this.scrapePage(params.selector || 'body');
                case 'get_page_chunk':
                    return this.getPageChunk(params.chunk_index || 0);
                case 'extract_data':
                    return await this.extractData(params.selector, params.fields);
                case 'get_element_text':
                    return await this.getElementText(params.selector);
                case 'wait':
                    return await this.wait(params.seconds || 1);
                case 'scroll':
                    return await this.scroll(params.direction || 'down', params.amount || 300);
                case 'select':
                    return await this.selectOption(params.selector, params.value);
                case 'screenshot':
                    return await this.screenshot();
                default:
                    return { success: false, result: `Unknown action: ${actionType}` };
            }
        } catch (err) {
            return { success: false, result: `Action failed: ${err.message}` };
        }
    }

    /**
     * Get or set the active tab to work on.
     * NEVER returns the extension's own tab — finds a real browser tab instead.
     */
    async getActiveTab() {
        if (this.activeTabId) {
            try {
                const tab = await chrome.tabs.get(this.activeTabId);
                // Make sure it's not an extension page
                if (tab && !tab.url?.startsWith('chrome-extension://')) return tab;
            } catch (e) {
                // Tab was closed, get a new one
            }
        }

        // Find a non-extension tab
        const tabs = await chrome.tabs.query({ currentWindow: true });
        const realTab = tabs.find(t => !t.url?.startsWith('chrome-extension://') && !t.url?.startsWith('chrome://'));
        if (realTab) {
            this.activeTabId = realTab.id;
            return realTab;
        }

        // Fallback: just get the active tab
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tab) {
            this.activeTabId = tab.id;
            return tab;
        }
        throw new Error('No active tab found');
    }

    /**
     * Navigate the current tab to a URL.
     * If current tab is the extension page, opens a new tab instead.
     */
    async navigate(url) {
        if (!url.startsWith('http')) url = 'https://' + url;
        const tab = await this.getActiveTab();

        // Safety: NEVER navigate the extension's own tab
        if (tab.url?.startsWith('chrome-extension://') || tab.url?.startsWith('chrome://')) {
            console.warn('⚠️ Cannot navigate extension tab — opening new tab instead');
            return await this.newTab(url);
        }

        await chrome.tabs.update(tab.id, { url });

        // Wait for page to finish loading
        await this.waitForTabLoad(tab.id);

        const updatedTab = await chrome.tabs.get(tab.id);
        return {
            success: true,
            result: `Navigated to ${updatedTab.url}. Page title: ${updatedTab.title}`,
            pageInfo: { url: updatedTab.url, title: updatedTab.title }
        };
    }

    /**
     * Open a new tab with the given URL.
     */
    async newTab(url) {
        if (url && !url.startsWith('http')) url = 'https://' + url;
        const tab = await chrome.tabs.create({ url: url || 'about:blank', active: true });
        this.activeTabId = tab.id;

        if (url) await this.waitForTabLoad(tab.id);

        const updatedTab = await chrome.tabs.get(tab.id);
        return {
            success: true,
            result: `Opened new tab: ${updatedTab.url}. Title: ${updatedTab.title}`,
            pageInfo: { url: updatedTab.url, title: updatedTab.title }
        };
    }

    /**
     * Click on an element by CSS selector.
     */
    async click(selector) {
        const tab = await this.getActiveTab();
        const results = await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            func: (sel) => {
                const el = document.querySelector(sel);
                if (!el) return { success: false, result: `Element not found: ${sel}` };
                el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                el.click();
                return {
                    success: true,
                    result: `Clicked: ${sel} (${el.tagName.toLowerCase()}, text: "${el.textContent?.trim().substring(0, 50) || ''}")`
                };
            },
            args: [selector]
        });
        return results[0]?.result || { success: false, result: 'Script execution failed' };
    }

    /**
     * Type text into an input field.
     */
    async type(selector, text) {
        const tab = await this.getActiveTab();
        const results = await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            func: (sel, txt) => {
                const el = document.querySelector(sel);
                if (!el) return { success: false, result: `Element not found: ${sel}` };
                el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                el.focus();
                el.value = '';
                // Simulate real typing for React/Vue/Angular compatibility
                const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
                    window.HTMLInputElement.prototype, 'value'
                )?.set || Object.getOwnPropertyDescriptor(
                    window.HTMLTextAreaElement.prototype, 'value'
                )?.set;
                if (nativeInputValueSetter) {
                    nativeInputValueSetter.call(el, txt);
                } else {
                    el.value = txt;
                }
                el.dispatchEvent(new Event('input', { bubbles: true }));
                el.dispatchEvent(new Event('change', { bubbles: true }));
                return { success: true, result: `Typed "${txt}" into ${sel}` };
            },
            args: [selector, text]
        });
        return results[0]?.result || { success: false, result: 'Script execution failed' };
    }

    /**
     * Press a keyboard key.
     */
    async pressKey(key) {
        const tab = await this.getActiveTab();
        const results = await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            func: (keyName) => {
                const keyMap = {
                    'Enter': { key: 'Enter', code: 'Enter', keyCode: 13 },
                    'Tab': { key: 'Tab', code: 'Tab', keyCode: 9 },
                    'Escape': { key: 'Escape', code: 'Escape', keyCode: 27 },
                    'Backspace': { key: 'Backspace', code: 'Backspace', keyCode: 8 },
                    'ArrowDown': { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 },
                    'ArrowUp': { key: 'ArrowUp', code: 'ArrowUp', keyCode: 38 },
                };
                const keyInfo = keyMap[keyName] || { key: keyName, code: keyName, keyCode: 0 };
                const active = document.activeElement || document.body;
                active.dispatchEvent(new KeyboardEvent('keydown', { ...keyInfo, bubbles: true }));
                active.dispatchEvent(new KeyboardEvent('keypress', { ...keyInfo, bubbles: true }));
                active.dispatchEvent(new KeyboardEvent('keyup', { ...keyInfo, bubbles: true }));

                // If Enter on a form, submit it
                if (keyName === 'Enter' && active.form) {
                    active.form.dispatchEvent(new Event('submit', { bubbles: true }));
                }
                return { success: true, result: `Pressed key: ${keyName}` };
            },
            args: [key]
        });
        return results[0]?.result || { success: false, result: 'Script execution failed' };
    }

    /**
     * Get page info — lightweight version for navigation.
     * Only returns key interactive elements (buttons, inputs, links) with short text.
     */
    async getPageInfo() {
        const tab = await this.getActiveTab();
        const results = await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            func: () => {
                const elements = [];
                const selectors = 'a, button, input, select, textarea, [role="button"]';
                document.querySelectorAll(selectors).forEach((el, i) => {
                    if (i > 40) return;
                    // Skip invisible elements
                    if (el.offsetParent === null && el.tagName !== 'INPUT') return;

                    const tag = el.tagName.toLowerCase();
                    const text = (el.textContent?.trim() || '').substring(0, 40).replace(/\s+/g, ' ');
                    const id = el.id || '';
                    const name = el.name || '';
                    const placeholder = el.placeholder || '';
                    const type = el.type || '';
                    const ariaLabel = el.getAttribute('aria-label') || '';

                    let selector = '';
                    if (id) selector = '#' + id;
                    else if (name) selector = `${tag}[name="${name}"]`;
                    else if (ariaLabel) selector = `${tag}[aria-label="${ariaLabel}"]`;
                    else if (el.className && typeof el.className === 'string') {
                        const cls = el.className.trim().split(/\s+/)[0];
                        if (cls) selector = `${tag}.${cls}`;
                    }
                    if (!selector) selector = tag;

                    elements.push({ tag, text, type, id, name, placeholder, selector });
                });

                return {
                    success: true,
                    result: `Page: ${document.title}\nURL: ${location.href}\n${elements.length} interactive elements found.`,
                    pageInfo: { title: document.title, url: location.href, elements }
                };
            }
        });
        return results[0]?.result || { success: false, result: 'Script execution failed' };
    }

    /**
     * Scrape page content — strips scripts, styles, SVGs.
     * Returns a CLEAN, minimal DOM representation (up to 100K chars).
     * Data is split into ~15K chunks. First chunk is returned immediately;
     * use get_page_chunk to retrieve subsequent chunks.
     */
    async scrapePage(rootSelector = 'body') {
        const tab = await this.getActiveTab();
        const results = await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            func: (rootSel) => {
                const root = document.querySelector(rootSel) || document.body;
                const MAX_TOTAL = 100000;  // 100K char limit

                function cleanNode(el, depth = 0, budget) {
                    if (budget.used >= MAX_TOTAL) return '';
                    if (depth > 10) return '';
                    const tag = el.tagName?.toLowerCase();
                    if (!tag) return '';

                    // Skip junk
                    const skip = ['script', 'style', 'svg', 'noscript', 'iframe', 'link', 'meta', 'head', 'br', 'hr'];
                    if (skip.includes(tag)) return '';
                    if (el.hidden || el.getAttribute('aria-hidden') === 'true') return '';
                    if (el.offsetParent === null && tag !== 'body' && tag !== 'html') return '';

                    // Build minimal representation
                    let attrs = '';
                    if (el.id) attrs += ` id="${el.id}"`;
                    if (el.className && typeof el.className === 'string') {
                        const cls = el.className.trim().split(/\s+/).slice(0, 3).join(' ');
                        if (cls) attrs += ` class="${cls}"`;
                    }
                    if (el.href) attrs += ` href="${el.href.substring(0, 80)}"`;
                    if (el.type) attrs += ` type="${el.type}"`;
                    if (el.name) attrs += ` name="${el.name}"`;
                    if (el.placeholder) attrs += ` placeholder="${el.placeholder.substring(0, 40)}"`;

                    // Get direct text (not children's text)
                    let directText = '';
                    for (const child of el.childNodes) {
                        if (child.nodeType === 3) {
                            const t = child.textContent.trim().replace(/\s+/g, ' ');
                            if (t) directText += t + ' ';
                        }
                    }
                    directText = directText.trim().substring(0, 100);

                    // Process children
                    let childContent = '';
                    for (const child of el.children) {
                        if (budget.used >= MAX_TOTAL) break;
                        const c = cleanNode(child, depth + 1, budget);
                        if (c) childContent += c;
                    }

                    // Skip empty containers
                    if (!directText && !childContent && !['input', 'select', 'textarea', 'img'].includes(tag)) return '';

                    const indent = '  '.repeat(depth);
                    let line;
                    if (childContent) {
                        line = `${indent}<${tag}${attrs}>${directText ? ' ' + directText : ''}\n${childContent}${indent}</${tag}>\n`;
                    } else {
                        line = `${indent}<${tag}${attrs}>${directText ? ' ' + directText : ''}</${tag}>\n`;
                    }

                    budget.used += line.length;
                    return line;
                }

                const budget = { used: 0 };
                const output = cleanNode(root, 0, budget);

                return {
                    success: true,
                    title: document.title,
                    url: location.href,
                    totalChars: output.length,
                    content: output,
                };
            },
            args: [rootSelector]
        });

        const raw = results[0]?.result;
        if (!raw || !raw.success) {
            return { success: false, result: 'Script execution failed' };
        }

        // Split into ~15K chunks
        const CHUNK_SIZE = 15000;
        const content = raw.content;
        const chunks = [];
        for (let i = 0; i < content.length; i += CHUNK_SIZE) {
            chunks.push(content.substring(i, i + CHUNK_SIZE));
        }
        this.lastScrapeChunks = chunks;

        // Return first chunk + metadata
        const totalChunks = chunks.length;
        return {
            success: true,
            result: `Page: ${raw.title}\nURL: ${raw.url}\n\nClean DOM (${raw.totalChars} chars total, ${totalChunks} chunks. Showing chunk 1/${totalChunks}):\n${chunks[0]}` +
                (totalChunks > 1 ? `\n\n... ${totalChunks - 1} more chunks available. Use get_page_chunk with chunk_index 1-${totalChunks - 1} to see more.` : ''),
        };
    }

    /**
     * Get a previously scraped page chunk by index.
     */
    getPageChunk(chunkIndex) {
        if (!this.lastScrapeChunks || this.lastScrapeChunks.length === 0) {
            return { success: false, result: 'No scraped data available. Use scrape_page first.' };
        }
        if (chunkIndex < 0 || chunkIndex >= this.lastScrapeChunks.length) {
            return { success: false, result: `Chunk index ${chunkIndex} out of range. Available: 0-${this.lastScrapeChunks.length - 1}` };
        }
        return {
            success: true,
            result: `Chunk ${chunkIndex + 1}/${this.lastScrapeChunks.length}:\n${this.lastScrapeChunks[chunkIndex]}`,
        };
    }

    /**
     * Extract structured data from repeating elements.
     * e.g. extract_data({selector: "div.product-card", fields: {name: "h2", price: ".price", link: "a@href"}})
     * Returns an array of objects with the extracted fields.
     */
    async extractData(selector, fields) {
        const tab = await this.getActiveTab();
        const results = await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            func: (sel, fieldMap) => {
                const containers = document.querySelectorAll(sel);
                if (containers.length === 0) {
                    return { success: false, result: `No elements found for: ${sel}` };
                }

                const data = [];
                containers.forEach((container, i) => {
                    if (i >= 20) return; // Limit to 20 items
                    const item = {};

                    if (fieldMap) {
                        // Structured extraction with field mapping
                        for (const [key, subSel] of Object.entries(fieldMap)) {
                            // Support @attribute syntax: "a@href" means get href from <a>
                            const [cssSel, attr] = subSel.split('@');
                            const el = container.querySelector(cssSel);
                            if (el) {
                                if (attr) {
                                    item[key] = el.getAttribute(attr) || '';
                                } else {
                                    item[key] = el.textContent?.trim().substring(0, 200) || '';
                                }
                            } else {
                                item[key] = null;
                            }
                        }
                    } else {
                        // Auto-extract: get all text, links, images
                        item.text = container.textContent?.trim().replace(/\s+/g, ' ').substring(0, 300) || '';
                        const link = container.querySelector('a');
                        if (link) item.link = link.href;
                        const img = container.querySelector('img');
                        if (img) item.image = img.src;
                    }

                    data.push(item);
                });

                return {
                    success: true,
                    result: `Extracted ${data.length} items from "${sel}":\n${JSON.stringify(data, null, 2)}`
                };
            },
            args: [selector, fields || null]
        });
        return results[0]?.result || { success: false, result: 'Script execution failed' };
    }

    /**
     * Get text content of an element.
     */
    async getElementText(selector) {
        const tab = await this.getActiveTab();
        const results = await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            func: (sel) => {
                const el = document.querySelector(sel);
                if (!el) return { success: false, result: `Element not found: ${sel}` };
                return { success: true, result: `Text of ${sel}: "${el.textContent?.trim()}"` };
            },
            args: [selector]
        });
        return results[0]?.result || { success: false, result: 'Script execution failed' };
    }

    /**
     * Wait for specified seconds.
     */
    async wait(seconds) {
        await new Promise(resolve => setTimeout(resolve, seconds * 1000));
        return { success: true, result: `Waited ${seconds} seconds` };
    }

    /**
     * Scroll the page.
     */
    async scroll(direction, amount) {
        const tab = await this.getActiveTab();
        await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            func: (dir, amt) => {
                window.scrollBy(0, dir === 'up' ? -amt : amt);
            },
            args: [direction, amount]
        });
        return { success: true, result: `Scrolled ${direction} by ${amount}px` };
    }

    /**
     * Select an option from a <select> element.
     */
    async selectOption(selector, value) {
        const tab = await this.getActiveTab();
        const results = await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            func: (sel, val) => {
                const el = document.querySelector(sel);
                if (!el) return { success: false, result: `Element not found: ${sel}` };
                el.value = val;
                el.dispatchEvent(new Event('change', { bubbles: true }));
                return { success: true, result: `Selected "${val}" in ${sel}` };
            },
            args: [selector, value]
        });
        return results[0]?.result || { success: false, result: 'Script execution failed' };
    }

    /**
     * Take a screenshot of the active tab.
     */
    async screenshot() {
        const tab = await this.getActiveTab();
        const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
        return { success: true, result: 'Screenshot captured', screenshot: dataUrl };
    }

    /**
     * Wait for a tab to finish loading.
     */
    waitForTabLoad(tabId, timeout = 15000) {
        return new Promise((resolve) => {
            const timer = setTimeout(() => {
                chrome.tabs.onUpdated.removeListener(listener);
                resolve(); // Resolve even on timeout
            }, timeout);

            const listener = (updatedTabId, changeInfo) => {
                if (updatedTabId === tabId && changeInfo.status === 'complete') {
                    clearTimeout(timer);
                    chrome.tabs.onUpdated.removeListener(listener);
                    // Small extra delay for dynamic content
                    setTimeout(resolve, 500);
                }
            };
            chrome.tabs.onUpdated.addListener(listener);
        });
    }
}

// Make available globally
if (typeof window !== 'undefined') {
    window.AIActionExecutor = AIActionExecutor;
}

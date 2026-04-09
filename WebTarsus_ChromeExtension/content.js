// content.js

let isRecording = false;

// Check state on load
chrome.runtime.sendMessage({ action: 'getRecordingState' }, (response) => {
    if (response && response.isRecording) {
        startRecorder();
    }
});


// --- Recorder Logic ---

function getCssPath(el) {
    if (!(el instanceof Element)) return;

    // 1. ID - Strongest
    if (el.id) {
        return '#' + el.id;
    }

    // 2. Data Attributes - Very robust for testing/automation
    const dataAttributes = ['data-testid', 'data-test', 'data-cy', 'data-automation-id'];
    for (const attr of dataAttributes) {
        if (el.hasAttribute(attr)) {
            return `[${attr}="${el.getAttribute(attr)}"]`;
        }
    }

    // 3. Name Attribute (Common for inputs)
    if (el.name && document.querySelectorAll(`[name="${el.name}"]`).length === 1) {
        return `[name="${el.name}"]`;
    }

    // 4. Class (Only if unique)
    if (el.className && typeof el.className === 'string') {
        const classes = el.className.split(/\s+/).filter(c => c.trim().length > 0);
        if (classes.length > 0) {
            const classSelector = '.' + classes.join('.');
            // simple check: if unique in document
            if (document.querySelectorAll(classSelector).length === 1) {
                return classSelector;
            }
        }
    }

    // 5. Fallback: Path
    const path = [];
    while (el.nodeType === Node.ELEMENT_NODE) {
        let selector = el.nodeName.toLowerCase();
        if (el.id) {
            selector += '#' + el.id;
            path.unshift(selector);
            break;
        } else {
            let sib = el, nth = 1;
            while (sib = sib.previousElementSibling) {
                if (sib.nodeName.toLowerCase() == selector)
                    nth++;
            }
            if (nth != 1)
                selector += ":nth-of-type(" + nth + ")";
        }
        path.unshift(selector);
        el = el.parentNode;
    }
    return path.join(" > ");
}

function handleInteraction(event) {
    if (!isRecording) return;
    const target = event.target;
    // We already know target from event, but let's confirm it's an element
    if (!target) return;

    const selector = getCssPath(target);
    if (!selector) return;

    let eventData = {
        type: event.type,
        selector: selector,
        timestamp: Date.now(),
        url: window.location.href
    };

    // Handle keyboard events - only record special keys
    if (event.type === 'keydown') {
        const specialKeys = ['Enter', 'Tab', 'Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Backspace', 'Delete'];
        if (!specialKeys.includes(event.key)) {
            return; // Don't record regular text input keys
        }
        eventData.type = 'keypress';
        eventData.key = event.key;
        eventData.keyCode = event.keyCode;
    } else if (event.type === 'input' || event.type === 'change' || event.type === 'blur') {
        if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') {
            eventData.value = target.value;
            // Normalize to 'change' for playback simple logic
            eventData.type = 'change';
        } else {
            return;
        }
    }

    chrome.runtime.sendMessage({
        action: 'recordEvent',
        event: eventData
    });
}

const eventsToRecord = ['click', 'change', 'blur', 'keydown'];

// --- Hover Highlighting ---
let lastHoveredElement = null;
let hoverHighlightDiv = null;
let selectorTooltip = null;

function createHoverHighlight() {
    // Create highlight overlay
    hoverHighlightDiv = document.createElement('div');
    hoverHighlightDiv.id = 'WebTarsus-hover-highlight';
    hoverHighlightDiv.style.cssText = `
        position: fixed;
        pointer-events: none;
        border: 2px solid #10b981;
        background: rgba(16, 185, 129, 0.1);
        z-index: 2147483646;
        transition: all 0.1s ease;
        display: none;
        border-radius: 4px;
    `;
    document.body.appendChild(hoverHighlightDiv);

    // Create selector tooltip
    selectorTooltip = document.createElement('div');
    selectorTooltip.id = 'WebTarsus-selector-tooltip';
    selectorTooltip.style.cssText = `
        position: fixed;
        background: #1e293b;
        color: #10b981;
        padding: 6px 12px;
        border-radius: 4px;
        font-family: monospace;
        font-size: 11px;
        z-index: 2147483647;
        pointer-events: none;
        display: none;
        max-width: 400px;
        word-break: break-all;
        box-shadow: 0 4px 12px rgba(0,0,0,0.3);
    `;
    document.body.appendChild(selectorTooltip);
}

function updateHoverHighlight(element) {
    if (!element || !hoverHighlightDiv) return;

    const rect = element.getBoundingClientRect();
    hoverHighlightDiv.style.left = rect.left + 'px';
    hoverHighlightDiv.style.top = rect.top + 'px';
    hoverHighlightDiv.style.width = rect.width + 'px';
    hoverHighlightDiv.style.height = rect.height + 'px';
    hoverHighlightDiv.style.display = 'block';

    // Get selector for tooltip
    const selector = getCssPath(element);
    selectorTooltip.textContent = selector || 'No selector';

    // Position tooltip above or below element
    const tooltipY = rect.top > 60 ? rect.top - 35 : rect.bottom + 5;
    selectorTooltip.style.left = Math.min(rect.left, window.innerWidth - 420) + 'px';
    selectorTooltip.style.top = tooltipY + 'px';
    selectorTooltip.style.display = 'block';
}

function hideHoverHighlight() {
    if (hoverHighlightDiv) hoverHighlightDiv.style.display = 'none';
    if (selectorTooltip) selectorTooltip.style.display = 'none';
}

function handleHover(event) {
    if (!isRecording) return;

    const target = event.target;
    if (target === lastHoveredElement) return;

    lastHoveredElement = target;
    updateHoverHighlight(target);
}

function handleMouseOut(event) {
    // Only hide if leaving to outside the document
    if (!event.relatedTarget || event.relatedTarget.nodeName === 'HTML') {
        hideHoverHighlight();
        lastHoveredElement = null;
    }
}

function startRecorder() {
    isRecording = true;
    console.log('WebTarsus: Recording started');

    // Create hover highlight elements
    createHoverHighlight();

    // Add event listeners
    eventsToRecord.forEach(eventType => {
        document.addEventListener(eventType, handleInteraction, true);
    });

    // Add hover tracking
    document.addEventListener('mouseover', handleHover, true);
    document.addEventListener('mouseout', handleMouseOut, true);

    showOverlay('Recording Started - Hover to see selectors');
}

function stopRecorder() {
    isRecording = false;

    eventsToRecord.forEach(eventType => {
        document.removeEventListener(eventType, handleInteraction, true);
    });

    // Remove hover tracking
    document.removeEventListener('mouseover', handleHover, true);
    document.removeEventListener('mouseout', handleMouseOut, true);

    // Remove highlight elements
    if (hoverHighlightDiv) {
        hoverHighlightDiv.remove();
        hoverHighlightDiv = null;
    }
    if (selectorTooltip) {
        selectorTooltip.remove();
        selectorTooltip = null;
    }
    lastHoveredElement = null;

    showOverlay('Recording Stopped');
}



// --- Player Logic (Single Step) ---

const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));

async function waitForElement(selector, timeout = 10000) {
    const startTime = Date.now();
    while (Date.now() - startTime < timeout) {
        const el = document.querySelector(selector);
        if (el) return el;
        await wait(200);
    }
    throw new Error(`Element not found: ${selector}`);
}

// Helper function to check if element is visible and interactable
function isElementInteractable(element) {
    if (!element) return false;
    const rect = element.getBoundingClientRect();
    const style = window.getComputedStyle(element);

    return (
        rect.width > 0 &&
        rect.height > 0 &&
        style.visibility !== 'hidden' &&
        style.display !== 'none' &&
        style.opacity !== '0'
    );
}

// Multiple click strategies for better reliability
async function tryClick(element, attempt = 1) {
    console.log(`[WebTarsus] Click attempt ${attempt}...`);

    try {
        // Strategy 1: Native click (most reliable for normal elements)
        if (attempt === 1) {
            element.click();
            return true;
        }

        // Strategy 2: Focus + Click (good for buttons/inputs)
        if (attempt === 2) {
            element.focus();
            await wait(100);
            element.click();
            return true;
        }

        // Strategy 3: JavaScript click (works when native fails)
        if (attempt === 3) {
            const clickEvent = new MouseEvent('click', {
                view: window,
                bubbles: true,
                cancelable: true
            });
            element.dispatchEvent(clickEvent);
            return true;
        }

        // Strategy 4: MouseDown + MouseUp sequence (for custom handlers)
        if (attempt === 4) {
            element.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
            await wait(50);
            element.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
            await wait(50);
            element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
            return true;
        }

        // Strategy 5: Pointer events (for modern web apps)
        if (attempt === 5) {
            element.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
            await wait(50);
            element.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true }));
            await wait(50);
            element.click();
            return true;
        }

        return false;
    } catch (e) {
        console.warn(`[WebTarsus] Click strategy ${attempt} failed:`, e);
        return false;
    }
}

async function executeStep(eventData) {
    const MAX_RETRIES = 3;
    let lastError = null;

    for (let retry = 0; retry < MAX_RETRIES; retry++) {
        try {
            if (retry > 0) {
                console.log(`[WebTarsus] Retry attempt ${retry + 1}/${MAX_RETRIES}...`);
                showOverlay(`Retry ${retry + 1}: ${eventData.type}`);
                await wait(1000); // Wait before retry
            } else {
                console.log('Executing step:', eventData);
                showOverlay(`Action: ${eventData.type} on ${eventData.selector}`);
            }

            // Wait before looking for element (user-configurable delay)
            if (eventData.waitBefore && eventData.waitBefore > 0) {
                console.log(`[WebTarsus] Waiting ${eventData.waitBefore}ms before step...`);
                showOverlay(`Waiting ${eventData.waitBefore}ms...`);
                await wait(eventData.waitBefore);
            }

            // Use custom timeout if specified, otherwise default 10 seconds
            const timeout = eventData.waitTimeout || 10000;
            const element = await waitForElement(eventData.selector, timeout);

            // Check if element is interactable
            if (!isElementInteractable(element)) {
                console.warn('[WebTarsus] Element not interactable, waiting...');
                await wait(500);
                if (!isElementInteractable(element)) {
                    throw new Error('Element is not interactable (hidden or zero size)');
                }
            }

            // Highlight
            const originalBorder = element.style.border;
            const originalBg = element.style.backgroundColor;
            element.style.border = "2px solid #6366f1";
            element.style.backgroundColor = "rgba(99, 102, 241, 0.1)";

            element.scrollIntoView({ behavior: 'smooth', block: 'center' });
            await wait(500);

            if (eventData.type === 'click') {
                // Try multiple click strategies
                let clickSuccess = false;
                for (let clickAttempt = 1; clickAttempt <= 5; clickAttempt++) {
                    if (await tryClick(element, clickAttempt)) {
                        clickSuccess = true;
                        console.log(`[WebTarsus] Click succeeded with strategy ${clickAttempt}`);
                        break;
                    }
                    await wait(200);
                }

                if (!clickSuccess) {
                    throw new Error('All click strategies failed');
                }

            } else if (eventData.type === 'keypress') {
                // Handle keyboard events
                element.focus();
                await wait(100);

                const keyEvent = new KeyboardEvent('keydown', {
                    key: eventData.key,
                    keyCode: eventData.keyCode,
                    code: eventData.key === 'Enter' ? 'Enter' : eventData.key === 'Tab' ? 'Tab' : eventData.key,
                    bubbles: true,
                    cancelable: true
                });
                element.dispatchEvent(keyEvent);

                // For Enter key, also dispatch a keyup and possibly submit the form
                if (eventData.key === 'Enter') {
                    await wait(50);
                    element.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }));
                    // Check if element is inside a form and submit it
                    const form = element.closest('form');
                    if (form) {
                        form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
                    }
                }

                console.log(`[WebTarsus] Key pressed: ${eventData.key}`);

            } else if (eventData.type === 'change') {
                // For inputs, try multiple approaches
                element.focus();
                await wait(100);

                element.value = eventData.value;
                element.dispatchEvent(new Event('input', { bubbles: true }));
                element.dispatchEvent(new Event('change', { bubbles: true }));
                element.dispatchEvent(new Event('blur', { bubbles: true }));
            }

            // Cleanup highlight
            setTimeout(() => {
                element.style.border = originalBorder;
                element.style.backgroundColor = originalBg;
            }, 500);

            // Notify success
            chrome.runtime.sendMessage({ action: 'stepComplete' });
            return; // Success - exit retry loop

        } catch (error) {
            lastError = error;
            console.error(`[WebTarsus] Attempt ${retry + 1} failed:`, error);

            if (retry === MAX_RETRIES - 1) {
                // Final attempt failed
                console.error('[WebTarsus] All retry attempts exhausted:', error);
                showOverlay(`Error: ${error.message}`);
                // Still notify step complete to continue (optional: could stop here)
                chrome.runtime.sendMessage({ action: 'stepComplete' });
            }
        }
    }
}


// --- UI Overlay ---
function showOverlay(text) {
    let overlay = document.getElementById('WebTarsus-overlay');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'WebTarsus-overlay';
        overlay.style.cssText = `
            position: fixed;
            bottom: 20px;
            right: 20px;
            background: #1e293b;
            color: white;
            padding: 10px 20px;
            border-radius: 8px;
            z-index: 2147483647; /* Max z-index */
            font-family: sans-serif;
            box-shadow: 0 4px 6px rgba(0,0,0,0.2);
            font-size: 14px;
            pointer-events: none;
            transition: opacity 0.3s;
        `;
        document.body.appendChild(overlay);
    }
    overlay.textContent = "WebTarsus: " + text;
    overlay.style.opacity = '1';

    // Reset timer
    if (overlay.dataset.timeout) clearTimeout(parseInt(overlay.dataset.timeout));

    overlay.dataset.timeout = setTimeout(() => {
        overlay.style.opacity = '0';
    }, 4000);
}


// --- Message Listener ---

// Track last right-clicked element for context menu scraping
let lastRightClickedElement = null;

document.addEventListener('contextmenu', (e) => {
    lastRightClickedElement = e.target;
}, true);

// Scrape element based on type
function scrapeElement(element, type, linkUrl, srcUrl) {
    if (!element) return null;

    let value = '';
    let label = type;

    switch (type) {
        case 'text':
            value = element.textContent?.trim() || '';
            break;
        case 'href':
            value = linkUrl || element.href || element.getAttribute('href') || '';
            break;
        case 'src':
            value = srcUrl || element.src || element.getAttribute('src') || '';
            break;
        case 'html':
            value = element.innerHTML || '';
            label = 'html';
            break;
        case 'attributes':
            const attrs = {};
            for (const attr of element.attributes) {
                attrs[attr.name] = attr.value;
            }
            value = JSON.stringify(attrs);
            label = 'attributes';
            break;
        default:
            value = element.textContent?.trim() || '';
    }

    return {
        type: type,
        label: label,
        value: value,
        selector: getCssPath(element),
        url: window.location.href,
        tagName: element.tagName?.toLowerCase()
    };
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    switch (request.action) {
        case 'startRecording':
            startRecorder();
            break;
        case 'stopRecording':
            stopRecorder();
            break;
        case 'executeStep':
            executeStep(request.event);
            break;
        case 'playbackFinished':
            showOverlay('Playback Completed!');
            break;
        case 'scrapeElement':
            if (lastRightClickedElement) {
                const data = scrapeElement(
                    lastRightClickedElement,
                    request.type,
                    request.linkUrl,
                    request.srcUrl
                );

                if (data && data.value) {
                    // Send to background for storage
                    chrome.runtime.sendMessage({
                        action: 'addScrapedData',
                        data: data
                    }, (response) => {
                        if (response && response.success) {
                            showOverlay(`📋 Scraped: ${data.value.substring(0, 50)}...`);
                        }
                    });
                } else {
                    showOverlay('⚠️ No data found to scrape');
                }
            }
            break;
    }
});

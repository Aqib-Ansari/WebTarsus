"""
Browser Tools
Wrapper tools for browser-use that the LangGraph agent can call.
Provides high-level browser actions as LangChain tools.
"""

from __future__ import annotations
import asyncio
from typing import Optional
from langchain_core.tools import tool


# ─── Browser Session Manager ───

class BrowserSession:
    """
    Manages a browser-use Agent session.
    Uses the user's actual Chrome profile (cookies, logins, sessions preserved).
    """

    def __init__(self):
        self._browser = None
        self._context = None

    async def ensure_browser(self):
        """Lazy-init browser-use Browser with the user's Chrome profile."""
        if self._browser is None:
            from browser_use import Browser
            from browser_use.browser.profile import BrowserProfile
            from config import config

            profile = BrowserProfile(
                user_data_dir=config.CHROME_USER_DATA_DIR,
            )

            self._browser = Browser(
                headless=config.HEADLESS,
                browser_profile=profile,
                disable_security=True,
            )
        return self._browser

    async def ensure_context(self):
        """Get or create a browser context (reuses the same one)."""
        if self._context is None:
            browser = await self.ensure_browser()
            self._context = await browser.new_context()
        return self._context

    async def get_page(self):
        """Get the current page from the active context."""
        context = await self.ensure_context()
        return await context.get_current_page()

    async def close(self):
        """Close the browser."""
        if self._browser:
            await self._browser.close()
            self._browser = None
            self._context = None


# Singleton session
_session = BrowserSession()


def get_session() -> BrowserSession:
    return _session


# ─── LangChain Tools ───

@tool
async def navigate_to(url: str) -> str:
    """Navigate the browser to a specific URL. Use this when you need to go to a webpage."""
    session = get_session()
    page = await session.get_page()
    await page.goto(url, wait_until="domcontentloaded", timeout=30000)
    title = await page.title()
    current_url = page.url
    return f"Navigated to {current_url}. Page title: {title}"


@tool
async def click_element(selector: str) -> str:
    """Click on an element identified by a CSS selector. Use this to click buttons, links, etc."""
    session = get_session()
    page = await session.get_page()
    try:
        await page.wait_for_selector(selector, timeout=10000)
        await page.click(selector)
        return f"Clicked element: {selector}"
    except Exception as e:
        return f"Failed to click {selector}: {str(e)}"


@tool
async def type_text(selector: str, text: str) -> str:
    """Type text into an input field identified by a CSS selector."""
    session = get_session()
    page = await session.get_page()
    try:
        await page.wait_for_selector(selector, timeout=10000)
        await page.fill(selector, text)
        return f"Typed '{text}' into {selector}"
    except Exception as e:
        return f"Failed to type into {selector}: {str(e)}"


@tool
async def press_key(key: str) -> str:
    """Press a keyboard key (e.g., Enter, Tab, Escape)."""
    session = get_session()
    page = await session.get_page()
    await page.keyboard.press(key)
    return f"Pressed key: {key}"


@tool
async def get_page_content() -> str:
    """Get a summary of the current page content including visible text and interactive elements."""
    session = get_session()
    page = await session.get_page()

    # Get page info
    title = await page.title()
    url = page.url

    # Extract key interactive elements
    elements = await page.evaluate("""
        () => {
            const results = [];
            const selectors = 'a, button, input, select, textarea, [role="button"], [onclick]';
            document.querySelectorAll(selectors).forEach((el, i) => {
                if (i > 50) return; // Limit to first 50 elements
                const tag = el.tagName.toLowerCase();
                const text = el.textContent?.trim().substring(0, 80) || '';
                const type = el.type || '';
                const name = el.name || '';
                const id = el.id || '';
                const placeholder = el.placeholder || '';
                const href = el.href || '';
                const classes = el.className?.toString().substring(0, 50) || '';
                
                let selector = '';
                if (id) selector = '#' + id;
                else if (name) selector = `[name="${name}"]`;
                else if (classes) selector = tag + '.' + classes.split(' ')[0];
                else selector = tag;
                
                results.push({
                    tag, text: text.substring(0, 60), type, name, id,
                    placeholder, href: href.substring(0, 100),
                    selector
                });
            });
            return results;
        }
    """)

    # Format as readable text
    lines = [f"Page: {title}", f"URL: {url}", "", "Interactive elements:"]
    for el in elements:
        desc = f"  [{el['tag']}]"
        if el['id']:
            desc += f" id={el['id']}"
        if el['text']:
            desc += f" text=\"{el['text']}\""
        if el['placeholder']:
            desc += f" placeholder=\"{el['placeholder']}\""
        if el['type']:
            desc += f" type={el['type']}"
        if el['href']:
            desc += f" href={el['href']}"
        desc += f"  -> selector: {el['selector']}"
        lines.append(desc)

    return "\n".join(lines)


@tool
async def get_element_text(selector: str) -> str:
    """Get the text content of an element identified by a CSS selector."""
    session = get_session()
    page = await session.get_page()
    try:
        await page.wait_for_selector(selector, timeout=10000)
        text = await page.text_content(selector)
        return f"Text content of {selector}: {text}"
    except Exception as e:
        return f"Failed to get text from {selector}: {str(e)}"


@tool
async def wait_seconds(seconds: int) -> str:
    """Wait for a specified number of seconds. Use this when you need to pause."""
    await asyncio.sleep(seconds)
    return f"Waited {seconds} seconds."


# All tools available to the browser agent
BROWSER_TOOLS = [
    navigate_to,
    click_element,
    type_text,
    press_key,
    get_page_content,
    get_element_text,
    wait_seconds,
]

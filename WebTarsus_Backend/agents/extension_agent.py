"""
WebTarsus Extension-Controlled Agent

Instead of using Playwright (separate browser), this agent sends action
commands BACK to the Chrome extension via WebSocket. The extension
executes them in the user's actual Chrome browser.

Flow:
  1. User sends task via WebSocket
  2. LLM plans the next action
  3. Backend sends action command to extension: {"type": "execute_action", "action": {...}}
  4. Extension executes it and sends back the result
  5. LLM sees the result and plans the next action
  6. Repeat until done
"""

from __future__ import annotations
import json
import re
from typing import Optional

from langchain_core.messages import SystemMessage, HumanMessage, AIMessage
from services.llm_service import get_llm
from services.memory_service import get_memory

EXTENSION_AGENT_PROMPT = """You are WebTarsus, an AI browser automation agent.
You control the user's Chrome browser through their Chrome extension.

You can perform these actions by responding with JSON action commands:

NAVIGATION & INTERACTION:
1. {"action": "new_tab", "params": {"url": "https://example.com"}}
   - Opens a NEW tab and navigates to the URL

2. {"action": "navigate", "params": {"url": "https://example.com"}}
   - Navigates the CURRENT tab to the URL

3. {"action": "click", "params": {"selector": "#someButton"}}
   - Clicks an element by CSS selector

4. {"action": "type", "params": {"selector": "#searchBox", "text": "hello"}}
   - Types text into an input field

5. {"action": "press_key", "params": {"key": "Enter"}}
   - Presses a keyboard key (Enter, Tab, Escape, Backspace, ArrowDown, ArrowUp)

6. {"action": "scroll", "params": {"direction": "down", "amount": 500}}
   - Scrolls the page up or down

7. {"action": "select", "params": {"selector": "#dropdown", "value": "option1"}}
   - Selects an option from a dropdown

8. {"action": "wait", "params": {"seconds": 2}}
   - Waits for a specified number of seconds

PAGE READING & SCRAPING:
9. {"action": "get_page_info", "params": {}}
   - Gets page title, URL, and interactive elements (buttons, inputs, links). LIGHTWEIGHT — use for navigation.

10. {"action": "scrape_page", "params": {"selector": "body"}}
    - Gets a CLEAN, minimal DOM tree (up to 100K chars).
    - Strips all scripts, CSS, SVGs. Keeps only tag, class, id, and text.
    - Results are returned in ~15K CHUNKS. First chunk is returned immediately.
    - If there are more chunks, use get_page_chunk to see the rest.
    - Pass a specific selector to scrape a section: {"selector": "div.search-results"}

11. {"action": "get_page_chunk", "params": {"chunk_index": 1}}
    - Gets the next chunk from the last scrape_page call.
    - Use this to see more of the page if needed (e.g., elements at the bottom).

12. {"action": "extract_data", "params": {"selector": "div.product-card", "fields": {"name": "h2", "price": ".price", "link": "a@href"}}}
    - Extracts structured data from repeating elements on the page.
    - "selector" = the repeating container (e.g., each product card)
    - "fields" = what to extract from each container. Use CSS selectors. Add @attr for attributes.
    - Returns a JSON array of extracted items.
    - Without "fields", auto-extracts text, first link, and first image.

13. {"action": "get_element_text", "params": {"selector": ".price"}}
    - Gets the text content of a single element

14. {"action": "screenshot", "params": {}}
    - Takes a screenshot of the current page. Returns visual image.

NOTE: Screenshots are AUTOMATICALLY captured after every action.
You will periodically see a screenshot of the page attached to the action result.
Use these screenshots to understand the visual layout and find elements.

SCRAPING STRATEGY:
When asked to scrape/find/extract data from a page:
1. Navigate to the page and wait for it to load
2. Use scrape_page to see the CLEAN structure (first chunk)
3. If needed, use get_page_chunk to see more of the page
4. Identify the repeating container selector
5. Use extract_data with specific field selectors to pull structured data
6. If element is not in chunk 0, check subsequent chunks with get_page_chunk

RULES:
1. Start with get_page_info to understand what's on the page.
2. Respond with EXACTLY ONE action at a time as a JSON code block.
3. After each action result, decide the next action.
4. Use precise CSS selectors. Prefer #id, then [name=...], then tag.class.
5. When done, respond with: "TASK COMPLETE:" followed by results.
6. If something fails, try alternative selectors.
7. For search: type the query, then press Enter, then wait 2-3 seconds.
8. CRITICAL: ALWAYS use new_tab to open websites. NEVER use navigate — the current tab may be the extension page. Navigating it will break the connection.
9. For scraping: ALWAYS use scrape_page first to find selectors, then extract_data.
10. If the page is long, check more chunks with get_page_chunk to find elements lower on the page.

ANTI-LOOP RULES (VERY IMPORTANT):
- NEVER repeat the exact same action with the same selector more than TWICE.
- If an action fails twice, CHANGE YOUR APPROACH completely (try a different selector, different strategy, or ask the user for help).
- If you are stuck (3+ failed attempts at the same thing), say "TASK COMPLETE: I was unable to complete this because [reason]" rather than keep trying.
- Track what you have already tried. Do NOT repeat failed approaches.
- If a form field won't accept input via type, try clicking it first, then typing, then pressing ArrowDown + Enter for autocomplete dropdowns.

RESPONSE FORMAT:
- To execute an action:
```json
{"action": "new_tab", "params": {"url": "https://flipkart.com"}}
```

- To report completion:
TASK COMPLETE: Found 5 Vivo phones on Flipkart:
1. Vivo Y100 - ₹17,999
2. Vivo T3 - ₹13,499
...
"""


class ExtensionControlledAgent:
    """
    Agent that controls the user's Chrome via the extension.
    Each call to `plan_next_action` returns either an action to execute
    or a text message (completion/question).
    """

    def __init__(self, task: str, provider: str = None, model: str = None):
        self.task = task
        self.llm = get_llm(provider, model)
        self.memory = get_memory("full_auto")

        # Build system prompt with memory context
        system_prompt = EXTENSION_AGENT_PROMPT + self.memory.get_context_prompt()

        self.messages = [
            SystemMessage(content=system_prompt),
            HumanMessage(content=f"Task: {task}"),
        ]
        self.completed = False
        self.step_count = 0
        self.max_steps = 100      # Hard limit on total steps
        self.max_retries = 3       # Max consecutive failures before aborting
        self.consecutive_failures = 0
        self.last_result_text = ""  # Track for memory

        # Conversation summarization config
        self.max_context_messages = 20  # Only summarize when exceeding this (85% of context)
        self.keep_recent = 3            # Keep last N message pairs

        # Loop detection
        self.action_history = []        # List of (action_type, selector) tuples
        self.completed_actions = []     # Successfully completed actions
        self.failed_actions = []        # Failed action attempts

        import logging
        self.logger = logging.getLogger("WebTarsus.agent")
        self.logger.info(f"🆕 New task: \"{task}\"")

    async def plan_next_action(self, last_result: dict = None) -> dict:
        """
        Ask the LLM to plan the next action.

        Args:
            last_result: The result from the last action execution.
                         {success: bool, result: str, pageInfo?: {...}}

        Returns:
            {
                "type": "action" | "message" | "complete" | "error",
                "action": {...} | None,  # For type=action
                "content": str,          # Human readable description
            }
        """
        self.step_count += 1
        self.logger.info(f"📍 Step {self.step_count}/{self.max_steps}")

        if self.step_count > self.max_steps:
            self.completed = True
            self.logger.warning(f"⚠️ Max steps ({self.max_steps}) reached. Stopping.")
            return {
                "type": "complete",
                "action": None,
                "content": f"Reached maximum steps ({self.max_steps}). Stopping. Here's what was accomplished so far.",
            }

        # Track consecutive failures
        if last_result:
            if last_result.get("success") is False:
                self.consecutive_failures += 1
                self.logger.warning(f"❌ Failure {self.consecutive_failures}/{self.max_retries}: {last_result.get('result', '')[:200]}")

                if self.consecutive_failures >= self.max_retries:
                    self.completed = True
                    self.logger.error(f"🛑 Max retries ({self.max_retries}) reached. Aborting.")
                    return {
                        "type": "error",
                        "action": None,
                        "content": f"Stopped after {self.max_retries} consecutive failures. Last error: {last_result.get('result', 'Unknown error')}",
                    }
            else:
                self.consecutive_failures = 0  # Reset on success

        # Add the last result as context
        if last_result:
            result_text = last_result.get("result", "")

            # Format page info if available
            page_info = last_result.get("pageInfo")
            if page_info and page_info.get("elements"):
                elements_desc = []
                for el in page_info["elements"][:50]:
                    desc = f"[{el.get('tag', '?')}]"
                    if el.get('id'):
                        desc += f" #{el['id']}"
                    if el.get('text'):
                        desc += f' text="{el["text"][:50]}"'
                    if el.get('placeholder'):
                        desc += f' placeholder="{el["placeholder"]}"'
                    if el.get('type'):
                        desc += f" type={el['type']}"
                    if el.get('href'):
                        desc += f" href={el['href'][:80]}"
                    desc += f"  → selector: {el.get('selector', '?')}"
                    elements_desc.append(desc)

                result_text += "\n\nInteractive elements:\n" + "\n".join(elements_desc)

            # Check if a screenshot is available
            screenshot_b64 = last_result.get("screenshot")

            # Include screenshot as vision content every 3 steps (to save tokens)
            if screenshot_b64 and self.step_count % 3 == 0:
                # OPTIMIZATION: Before adding a new screenshot, convert any older
                # multimodal messages back to plain text. This prevents the context 
                # from bloating with multiple base64 images, which causes API hangs.
                from langchain_core.messages import HumanMessage as HM
                for i, msg in enumerate(self.messages):
                    if isinstance(msg, HM) and isinstance(msg.content, list):
                        text_only = " ".join(p.get("text", "") for p in msg.content if isinstance(p, dict) and p.get("type") == "text").strip()
                        self.messages[i] = HM(content=text_only)

                # Strip the data URL prefix (data:image/jpeg;base64,...) if present
                if "," in screenshot_b64:
                    image_data = screenshot_b64.split(",", 1)[1]
                else:
                    image_data = screenshot_b64

                self.messages.append(HM(content=[
                    {"type": "text", "text": f"Action result:\n{result_text}\n\n📸 Here's what the page looks like now:"},
                    {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{image_data}"}},
                ]))
                self.logger.info(f"📸 Screenshot included in step {self.step_count} (old screenshots stripped)")
            else:
                self.messages.append(HumanMessage(content=f"Action result:\n{result_text}"))

            self.logger.info(f"📥 Result: {result_text[:300]}")

        # Check for loops BEFORE asking the LLM
        loop_warning = self._detect_loop()
        if loop_warning:
            self.messages.append(HumanMessage(content=loop_warning))
            self.logger.warning(f"🔄 Loop detected! Injecting warning.")

        # Ask LLM for next action
        # Summarize conversation if it's getting too long
        self._summarize_conversation()

        self.logger.info("🤔 Asking LLM for next action...")
        response = await self.llm.ainvoke(self.messages)
        self.messages.append(response)

        content = response.content.strip()
        self.logger.info(f"💬 LLM response: {content[:300]}")

        # Check if it's a completion message
        if "TASK COMPLETE" in content.upper():
            self.completed = True
            self.logger.info("✅ Task completed by agent.")

            # Save to memory
            self.memory.add_task(self.task, content[:500], success=True)
            self._extract_learnings(content)

            return {
                "type": "complete",
                "action": None,
                "content": content,
            }

        # Try to extract JSON action from the response
        action = self._extract_action(content)

        if action:
            action_key = f"{action.get('action')}:{json.dumps(action.get('params', {}), sort_keys=True)}"
            self.action_history.append(action_key)
            self.logger.info(f"🎯 Action: {action.get('action')} → {json.dumps(action.get('params', {}), default=str)[:200]}")
            return {
                "type": "action",
                "action": action,
                "content": f"Step {self.step_count}: {action.get('action', '?')} → {json.dumps(action.get('params', {}), default=str)[:150]}",
            }
        else:
            # It's a text message (question, clarification, etc.)
            self.logger.info(f"💬 Agent message (not an action): {content[:200]}")
            return {
                "type": "message",
                "action": None,
                "content": content,
            }

    def save_failure(self, error_msg: str):
        """Save a failed task to memory."""
        self.memory.add_task(self.task, f"FAILED: {error_msg[:300]}", success=False)

    def _extract_learnings(self, text: str):
        """Extract useful learnings from agent output and save to memory."""
        # Extract CSS selector patterns discovered during this task
        selectors = re.findall(r'selector[:\s]+["\']?([#\.\w\[\]\-="\']+)["\']?', text, re.IGNORECASE)
        for sel in selectors[:5]:
            if len(sel) > 3:
                self.memory.add_learning(f"Selector on this page: {sel}")

        # Extract any site-specific patterns
        urls = re.findall(r'https?://([\w\.]+)', text)
        for url in set(urls[:3]):
            self.memory.add_learning(f"Visited site: {url}")

    def _summarize_conversation(self):
        """
        Conversation summarization middleware.
        Only triggers when messages exceed 85% of budget (~20 messages).
        Produces a summary that clearly separates COMPLETED vs FAILED actions.
        """
        non_system = [m for m in self.messages if not isinstance(m, SystemMessage)]

        if len(non_system) <= self.max_context_messages:
            return  # Still within budget

        self.logger.info(f"📦 Summarizing conversation ({len(non_system)} messages → keeping last {self.keep_recent * 2})")

        system_msg = self.messages[0]

        keep_count = self.keep_recent * 2
        recent_messages = non_system[-keep_count:]
        task_msg = non_system[0]
        old_messages = non_system[1:-keep_count]

        if not old_messages:
            return

        # Build a smart summary that tracks progress
        completed = []
        tried_failed = []
        observations = []

        for msg in old_messages:
            # Handle multimodal messages (text + image) — extract text only
            raw_content = msg.content
            if isinstance(raw_content, list):
                # Multimodal message — extract text parts, skip images
                content = " ".join(p.get("text", "") for p in raw_content if isinstance(p, dict) and p.get("type") == "text").strip()
            else:
                content = raw_content.strip()
            if isinstance(msg, AIMessage):
                # Extract action from AI messages
                action_match = re.search(r'"action"\s*:\s*"(\w+)"', content)
                if action_match:
                    action_name = action_match.group(1)
                    completed.append(f"  • {action_name}: {content[:100]}")
            else:
                # Result messages
                if 'success' in content.lower() or 'navigated' in content.lower():
                    if len(content) > 200:
                        observations.append(f"  • {content[:150]}...")
                    else:
                        observations.append(f"  • {content[:200]}")
                elif 'not found' in content.lower() or 'failed' in content.lower():
                    tried_failed.append(f"  • {content[:150]}")

        summary_parts = [f"PROGRESS SUMMARY (steps 1-{self.step_count - len(recent_messages)//2}):"]

        if completed:
            summary_parts.append("\nACTIONS TAKEN:\n" + "\n".join(completed[-15:]))
        if tried_failed:
            summary_parts.append("\n❌ FAILED ATTEMPTS (DO NOT REPEAT THESE):\n" + "\n".join(tried_failed[-10:]))
        if observations:
            summary_parts.append("\nKEY OBSERVATIONS:\n" + "\n".join(observations[-5:]))

        summary_parts.append("\n⚠️ Remember: Do NOT repeat actions that already failed. Try a completely different approach.")
        summary_parts.append("Continue from the recent messages below.")

        summary_text = "\n".join(summary_parts)

        self.messages = [
            system_msg,
            task_msg,
            HumanMessage(content=summary_text),
        ] + recent_messages

        self.logger.info(f"📦 Compressed to {len(self.messages)} messages")

    def _detect_loop(self) -> Optional[str]:
        """
        Detect if the agent is stuck in a loop.
        Returns a warning message to inject, or None.
        """
        if len(self.action_history) < 3:
            return None

        # Check if the last 3 actions are the same
        last_3 = self.action_history[-3:]
        if len(set(last_3)) == 1:
            repeated_action = last_3[0]
            self.logger.warning(f"🔄 LOOP: '{repeated_action}' repeated 3 times")
            return f"""⚠️ LOOP DETECTED: You have repeated the EXACT SAME action 3 times in a row:
"{repeated_action}"

This is NOT working. You MUST:
1. STOP trying this approach immediately
2. Try a COMPLETELY DIFFERENT selector or strategy
3. If you've tried 3+ different approaches and none work, say "TASK COMPLETE: Unable to complete because [specific reason]"

Do NOT repeat the same action again."""

        # Check if similar actions (same type + similar target) repeated 5+ times
        recent_10 = self.action_history[-10:]
        from collections import Counter
        action_counts = Counter(recent_10)
        for action_key, count in action_counts.items():
            if count >= 5:
                self.logger.warning(f"🔄 SOFT LOOP: '{action_key[:80]}' appeared {count} times in last 10")
                return f"""⚠️ PATTERN DETECTED: You keep trying variations of the same thing ({count} times in last 10 steps).
You are going in circles. Either:
1. Try a fundamentally different approach
2. Ask the user for clarification
3. Say "TASK COMPLETE: Unable to complete because [reason]"

What you've been trying is NOT working. Change strategy NOW."""

        return None

    def _extract_action(self, text: str) -> Optional[dict]:
        """Extract a JSON action from the LLM response."""
        # Try to find JSON in code block
        import re

        # Match ```json ... ``` blocks
        json_match = re.search(r'```(?:json)?\s*\n?({.*?})\s*\n?```', text, re.DOTALL)
        if json_match:
            try:
                return json.loads(json_match.group(1))
            except json.JSONDecodeError:
                pass

        # Try to find raw JSON object
        json_match = re.search(r'({["\s]*"action"["\s]*:.*?})\s*$', text, re.DOTALL)
        if json_match:
            try:
                return json.loads(json_match.group(1))
            except json.JSONDecodeError:
                pass

        # Try parsing the whole text as JSON
        try:
            parsed = json.loads(text)
            if isinstance(parsed, dict) and "action" in parsed:
                return parsed
        except json.JSONDecodeError:
            pass

        return None

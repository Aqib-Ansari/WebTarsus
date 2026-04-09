"""
WebTarsus Backend Configuration
Loads settings from environment variables.
"""

import os
from dotenv import load_dotenv

load_dotenv()


class Config:
    # LLM
    GOOGLE_API_KEY: str = os.getenv("GOOGLE_API_KEY", "")
    OPENAI_API_KEY: str = os.getenv("OPENAI_API_KEY", "")
    DEFAULT_LLM_PROVIDER: str = os.getenv("DEFAULT_LLM_PROVIDER", "gemini")
    GEMINI_MODEL: str = os.getenv("GEMINI_MODEL", "gemini-2.5-flash")
    OPENAI_MODEL: str = os.getenv("OPENAI_MODEL", "gpt-4o")

    # Server
    HOST: str = os.getenv("HOST", "0.0.0.0")
    PORT: int = int(os.getenv("PORT", "8765"))

    # Browser — use your actual Chrome profile (keeps logins, cookies, sessions)
    HEADLESS: bool = os.getenv("BROWSER_HEADLESS", "false").lower() == "true"
    BROWSER_TIMEOUT: int = int(os.getenv("BROWSER_TIMEOUT", "30000"))

    # Path to Chrome user data directory (your profile with logins/cookies)
    # Windows default: C:\Users\<username>\AppData\Local\Google\Chrome\User Data
    CHROME_USER_DATA_DIR: str = os.getenv(
        "CHROME_USER_DATA_DIR",
        os.path.join(os.environ.get("LOCALAPPDATA", ""), "Google", "Chrome", "User Data")
    )
    # Chrome profile folder name ("Default", "Profile 1", etc.)
    CHROME_PROFILE: str = os.getenv("CHROME_PROFILE", "Default")

    # Path to Chrome executable (auto-detected if empty)
    CHROME_PATH: str = os.getenv("CHROME_PATH", "")


config = Config()

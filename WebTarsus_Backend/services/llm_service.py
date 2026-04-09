"""
LLM Service
Configures and provides LangChain LLM instances based on user settings.
"""

from config import config


def get_llm(provider: str = None, model: str = None):
    """
    Get a LangChain ChatModel instance.

    Args:
        provider: "gemini" or "openai". Defaults to config.
        model: Model name override. Defaults to config.

    Returns:
        A LangChain ChatModel instance.
    """
    provider = provider or config.DEFAULT_LLM_PROVIDER

    if provider == "gemini":
        from langchain_google_genai import ChatGoogleGenerativeAI

        return ChatGoogleGenerativeAI(
            model=model or config.GEMINI_MODEL,
            google_api_key=config.GOOGLE_API_KEY,
            temperature=0.1,
        )

    elif provider == "openai":
        from langchain_openai import ChatOpenAI

        return ChatOpenAI(
            model=model or config.OPENAI_MODEL,
            api_key=config.OPENAI_API_KEY,
            temperature=0.1,
        )

    else:
        raise ValueError(f"Unsupported LLM provider: {provider}")

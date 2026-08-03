-- EXTENSION: per-project LLM selection (UI-selectable agent).
-- API keys are NEVER stored here — they live in AI-service env vars.
alter table projects
  add column ai_provider text default 'default'
    check (ai_provider in ('default','openai','anthropic','deepseek','groq','openrouter','ollama','custom')),
  add column ai_model text;

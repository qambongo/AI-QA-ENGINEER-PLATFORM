-- Per-exploration LLM override (UI-selectable at launch; falls back to project setting).
alter table explorations
  add column ai_provider text default 'default'
    check (ai_provider in ('default','openai','anthropic','deepseek','groq','openrouter','ollama','custom')),
  add column ai_model text;

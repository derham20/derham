"""AI answers cached in Redis: the same question isn't asked twice, and a cache that's down changes nothing."""

from pydantic import BaseModel

from app.core import llm


class Answer(BaseModel):
    status: str


def test_the_same_question_is_answered_from_the_cache(client, monkeypatch):
    asked: list[str] = []

    async def model(messages, schema, *, model=None):
        asked.append(messages[-1]["content"])
        return schema(status=f"answer {len(asked)}")

    monkeypatch.setattr(llm, "_chat_json", model)
    run = client.portal.call  # the app's own event loop (its Redis connection lives there)

    def ask(text, cached=True):
        return run(lambda: llm.chat_json([{"role": "user", "content": text}], Answer, cached=cached))

    assert ask("clause 1").status == "answer 1"
    assert ask("clause 1").status == "answer 1"  # from Redis: the model isn't asked again
    assert ask("clause 2").status == "answer 2"  # another question: asked
    assert ask("clause 1", cached=False).status == "answer 3"  # not cached when not asked to
    assert asked == ["clause 1", "clause 2", "clause 1"]


def test_a_cache_that_is_down_is_skipped(client, monkeypatch):
    async def model(messages, schema, *, model=None):
        return schema(status="from the model")

    class Down:
        async def get(self, key):
            raise ConnectionError("redis is down")

        async def set(self, *args, **kwargs):
            raise ConnectionError("redis is down")

    monkeypatch.setattr(llm, "_chat_json", model)
    monkeypatch.setattr(llm, "redis", Down())
    result = client.portal.call(lambda: llm.chat_json([{"role": "user", "content": "x"}], Answer, cached=True))
    assert result.status == "from the model"


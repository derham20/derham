from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncConnection

from app.generated.db import models
from app.generated.db.notifications import AsyncQuerier


class NotificationRepository:
    def __init__(self, conn: AsyncConnection):
        self.q = AsyncQuerier(conn)

    async def create(self, user_id: UUID, type_: str, body: str, link: str | None) -> models.Notification:
        row = await self.q.create_notification(user_id=user_id, type=type_, body=body, link=link)
        assert row is not None
        return row

    async def inbox(self, user_id: UUID, limit: int) -> list[models.Notification]:
        return [n async for n in self.q.list_notifications(user_id=user_id, max_rows=limit)]

    async def unread_count(self, user_id: UUID) -> int:
        return await self.q.count_unread_notifications(user_id=user_id) or 0

    async def mark_read(self, notification_id: UUID, user_id: UUID) -> models.Notification | None:
        return await self.q.mark_notification_read(id=notification_id, user_id=user_id)

    async def mark_all_read(self, user_id: UUID) -> int:
        return await self.q.mark_all_notifications_read(user_id=user_id)

    async def preferences(self, user_id: UUID) -> models.NotificationPreference:
        saved = await self.q.get_notification_preferences(user_id=user_id)
        return saved or models.NotificationPreference(
            user_id=user_id, contract_updates=True, policy_changes=True, approval_requests=True)

    async def save_preferences(self, prefs: models.NotificationPreference) -> models.NotificationPreference:
        row = await self.q.save_notification_preferences(
            user_id=prefs.user_id, contract_updates=prefs.contract_updates,
            policy_changes=prefs.policy_changes, approval_requests=prefs.approval_requests)
        assert row is not None
        return row

    async def announce(self, payload: str) -> None:
        await self.q.announce(payload=payload)

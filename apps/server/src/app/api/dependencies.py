from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncConnection

from app.core.database import get_conn

DbConn = Annotated[AsyncConnection, Depends(get_conn)]

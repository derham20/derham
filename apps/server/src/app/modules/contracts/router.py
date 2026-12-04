from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query

from app.api.dependencies import DbConn, Editor, Viewer
from app.modules.contracts.repository import ContractRepository
from app.modules.contracts.schemas import ContractContentIn, ContractOut, ContractStatus, DashboardStatsOut, MessageOut, SortBy
from app.modules.contracts.service import ContractService, to_out

router = APIRouter(tags=["contracts"])


def get_contract_service(conn: DbConn) -> ContractService:
    return ContractService(ContractRepository(conn))


Service = Annotated[ContractService, Depends(get_contract_service)]


@router.get("/contracts")
async def list_contracts(
    user: Viewer,
    service: Service,
    status: ContractStatus | None = None,
    skip: Annotated[int, Query(ge=0)] = 0,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    sort_by: SortBy = "created_at",
    sort_order: Annotated[str, Query(pattern="^(asc|desc)$")] = "desc",
) -> list[ContractOut]:
    rows = await service.list(user, status, f"{sort_by}_{sort_order}", skip, limit)
    return [to_out(r) for r in rows]


@router.get("/contracts/stats")
async def contract_stats(user: Viewer, service: Service) -> DashboardStatsOut:
    return await service.stats(user)


@router.delete("/contract/{contract_id}")
async def delete_contract(contract_id: UUID, user: Editor, service: Service) -> MessageOut:
    await service.delete(user, contract_id)
    return MessageOut(message="Contract deleted")


@router.post("/contract/content", status_code=201)
async def create_from_content(data: ContractContentIn, user: Editor, service: Service) -> ContractOut:
    return to_out(await service.create(user, data.file_name, data.category or None, data.content, "written"))

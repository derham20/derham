from typing import Annotated
from uuid import UUID

from urllib.parse import quote

from fastapi import APIRouter, Depends, File, Form, Query, Response, UploadFile

from app.api.dependencies import DbConn, Member
from app.modules.contracts.repository import ContractRepository
from app.core.errors import AppError
from app.modules.contracts.files import MAX_UPLOAD_BYTES
from app.modules.contracts.schemas import (
    Category,
    ClauseUpdateIn,
    ContractUpdateIn,
    RegenerationOut,
    StatusUpdateIn,
    TreatmentStatusOut,
    VersionOut,
    ComplianceCheckIn,
    ContractContentIn,
    ContractOut,
    ContractStatus,
    DashboardStatsOut,
    FileName,
    JobStarted,
    MessageOut,
    SortBy,
)
from app.modules.contracts.service import ContractService, to_out

router = APIRouter(tags=["contracts"])


def get_contract_service(conn: DbConn) -> ContractService:
    return ContractService(ContractRepository(conn))


Service = Annotated[ContractService, Depends(get_contract_service)]


@router.get("/contracts")
async def list_contracts(
    user: Member,
    service: Service,
    status: ContractStatus | None = None,
    skip: Annotated[int, Query(ge=0)] = 0,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    sort_by: SortBy = "created_at",
    sort_order: Annotated[str, Query(pattern="^(asc|desc)$")] = "desc",
) -> list[ContractOut]:
    rows = await service.list_contracts(user, status, f"{sort_by}_{sort_order}", skip, limit)
    return [to_out(r) for r in rows]


@router.get("/contracts/stats")
async def contract_stats(user: Member, service: Service) -> DashboardStatsOut:
    return await service.stats(user)


@router.delete("/contract/{contract_id}")
async def delete_contract(contract_id: UUID, user: Member, service: Service) -> MessageOut:
    await service.delete(user, contract_id)
    return MessageOut(message="Contract deleted")


@router.post("/contract/content", status_code=201)
async def create_from_content(data: ContractContentIn, user: Member, service: Service) -> ContractOut:
    return to_out(await service.create(user, data.file_name, data.category or None, data.content, "written"))


@router.post("/contract/upload", status_code=201)
async def upload_contract(
    user: Member,
    service: Service,
    file: Annotated[UploadFile, File()],
    name: Annotated[FileName | None, Form()] = None,
    category: Annotated[Category | None, Form()] = None,
) -> ContractOut:
    data = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise AppError(413, "File is too large (max 20 MB)")
    if not data:
        raise AppError(422, "The file is empty")
    row = await service.upload(
        user, file.filename or "contract", file.content_type or "application/octet-stream", data, name, category or None
    )
    return to_out(row)


@router.post("/contract/{contract_id}/extract-clauses", status_code=202)
async def extract_clauses(contract_id: UUID, user: Member, service: Service) -> JobStarted:
    return JobStarted(job_id=await service.start_job(user, contract_id, "extract_clauses"))


@router.post("/contract/{contract_id}/compliance-check", status_code=202)
async def compliance_check(
    contract_id: UUID, user: Member, service: Service, data: ComplianceCheckIn | None = None
) -> JobStarted:
    policy_ids = [str(p) for p in (data.policy_ids or [])] if data else []
    return JobStarted(job_id=await service.start_job(user, contract_id, "compliance_check", policy_ids))


@router.post("/contract/{contract_id}/retry", status_code=202)
async def retry_processing(contract_id: UUID, user: Member, service: Service) -> JobStarted:
    return JobStarted(job_id=await service.retry(user, contract_id))


@router.get("/contract/{contract_id}")
async def get_contract(contract_id: UUID, user: Member, service: Service) -> ContractOut:
    return await service.out(await service.get_row(user, contract_id))


@router.get("/contract/{contract_id}/treatment-status")
async def treatment_status(contract_id: UUID, user: Member, service: Service) -> TreatmentStatusOut:
    return await service.treatment_status(user, contract_id)


@router.patch("/contract/{contract_id}")
async def update_contract(contract_id: UUID, data: ContractUpdateIn, user: Member, service: Service) -> ContractOut:
    return await service.out(await service.update(user, contract_id, data))


@router.patch("/contract/{contract_id}/clauses/{clause_id}")
async def update_clause(
    contract_id: UUID, clause_id: str, data: ClauseUpdateIn, user: Member, service: Service
) -> ContractOut:
    return await service.out(await service.update_clause(user, contract_id, clause_id, data))


@router.post("/contract/{contract_id}/clauses/{clause_id}/regenerate")
async def regenerate_clause(contract_id: UUID, clause_id: str, user: Member, service: Service) -> RegenerationOut:
    return await service.regenerate_clause(user, contract_id, clause_id)


@router.patch("/contract/{contract_id}/status")
async def update_status(contract_id: UUID, data: StatusUpdateIn, user: Member, service: Service) -> ContractOut:
    return await service.out(await service.update_status(user, contract_id, data))


@router.get("/contract/{contract_id}/versions")
async def list_versions(
    contract_id: UUID,
    user: Member,
    service: Service,
    skip: Annotated[int, Query(ge=0)] = 0,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
) -> list[VersionOut]:
    return await service.versions(user, contract_id, skip, limit)


@router.get("/contract/{contract_id}/file")
async def original_file(contract_id: UUID, user: Member, service: Service) -> Response:
    """The uploaded original (PDF, scan, photo, DOCX) as stored. Its Content-Type picks the viewer: the contract's
    name may have no extension."""
    data, content_type, file_name = await service.original_file(user, contract_id)
    return Response(
        data, media_type=content_type,
        headers={"Content-Disposition": f"inline; filename*=UTF-8''{quote(file_name)}"},
    )


@router.get("/contract/{contract_id}/export.pdf")
async def export_pdf(contract_id: UUID, user: Member, service: Service) -> Response:
    name, data = await service.export_pdf(user, contract_id)
    return Response(
        data, media_type="application/pdf",
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quote(name)}.pdf"},
    )

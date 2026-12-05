from typing import Annotated
from uuid import UUID

from urllib.parse import quote

from fastapi import APIRouter, Depends, File, Form, Query, Response, UploadFile

from app.api.dependencies import DbConn, Member
from app.modules.contracts.repository import ContractRepository
from app.core.errors import AppError
from app.modules.contracts.files import MAX_UPLOAD_BYTES
from app.modules.documents.importers import MAX_IMAGE_BYTES
from app.modules.contracts.schemas import (
    AssigneeOut,
    AssigneesIn,
    Category,
    ClauseUpdateIn,
    ContractUpdateIn,
    RegenerationOut,
    StatusUpdateIn,
    TreatmentStatusOut,
    VersionDetailOut,
    VersionOut,
    ComplianceCheckIn,
    ContractContentIn,
    ContractOut,
    ChangesOut,
    ContractStatus,
    DashboardStatsOut,
    DocumentTypeIn,
    FileName,
    JobStarted,
    MessageOut,
    SortBy,
)
from app.modules.contracts.service import ContractService, to_out
from app.core.ratelimit import AI_ANALYSIS, UPLOAD, limited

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
    """FR-ACC-01: owners get every contract; anyone else the ones they uploaded or were assigned."""
    rows = await service.list_contracts(user, status, f"{sort_by}_{sort_order}", skip, limit)
    assignees = await service.assignees_of([r.id for r in rows])
    return [to_out(r).model_copy(update={"assignees": assignees.get(r.id, [])}) for r in rows]


@router.get("/contract/{contract_id}/assignees")
async def list_assignees(contract_id: UUID, user: Member, service: Service) -> list[AssigneeOut]:
    """Who else may open this contract, besides the owners and its uploader."""
    await service.get_row(user, contract_id)
    return (await service.assignees_of([contract_id])).get(contract_id, [])


@router.put("/contract/{contract_id}/assignees")
async def set_assignees(contract_id: UUID, data: AssigneesIn, user: Member, service: Service) -> list[AssigneeOut]:
    """Owners only: the list given replaces who has the contract. Newly assigned people get a notification."""
    return await service.set_assignees(user, contract_id, data.user_ids)


@router.get("/contracts/stats")
async def contract_stats(user: Member, service: Service) -> DashboardStatsOut:
    return await service.stats(user)


@router.delete("/contract/{contract_id}")
async def delete_contract(contract_id: UUID, user: Member, service: Service) -> MessageOut:
    await service.delete(user, contract_id)
    return MessageOut(message="Contract deleted")


@router.post("/contract/content", status_code=201, dependencies=[Depends(limited(UPLOAD))])
async def create_from_content(data: ContractContentIn, user: Member, service: Service) -> ContractOut:
    return to_out(await service.create(user, data.file_name, data.category or None, data.content, "written"))


@router.post("/contract/upload", status_code=201, dependencies=[Depends(limited(UPLOAD))])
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


@router.post("/contract/{contract_id}/extract-clauses", status_code=202,
             dependencies=[Depends(limited(AI_ANALYSIS))])
async def extract_clauses(contract_id: UUID, user: Member, service: Service) -> JobStarted:
    return JobStarted(job_id=await service.start_job(user, contract_id, "extract_clauses"))


@router.post("/contract/{contract_id}/compliance-check", status_code=202,
             dependencies=[Depends(limited(AI_ANALYSIS))])
async def compliance_check(
    contract_id: UUID, user: Member, service: Service, data: ComplianceCheckIn | None = None
) -> JobStarted:
    policy_ids = [str(p) for p in (data.policy_ids or [])] if data else []
    return JobStarted(job_id=await service.start_job(user, contract_id, "compliance_check", policy_ids))


@router.post("/contract/{contract_id}/retry", status_code=202, dependencies=[Depends(limited(AI_ANALYSIS))])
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


@router.post("/contract/{contract_id}/clauses/{clause_id}/regenerate", dependencies=[Depends(limited(AI_ANALYSIS))])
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


@router.get("/contract/{contract_id}/changes")
async def get_changes(contract_id: UUID, user: Member, service: Service) -> ChangesOut:
    """FR-WF-02: the original and the current text side by side, each change credited to the person who made it."""
    return await service.changes(user, contract_id)


@router.get("/contract/{contract_id}/versions/{version}")
async def get_version(contract_id: UUID, version: int, user: Member, service: Service) -> VersionDetailOut:
    """One version as it was: its text and formatted document, who made it and when."""
    return await service.version(user, contract_id, version)


@router.put("/contract/{contract_id}/document-type", dependencies=[Depends(limited(AI_ANALYSIS))])
async def choose_document_type(contract_id: UUID, data: DocumentTypeIn, user: Member, service: Service) -> ContractOut:
    """Sets what kind of document it is (the analysis keeps a person's choice) and analyses it again for that kind."""
    return to_out(await service.choose_document_type(user, contract_id, data.document_type))


@router.get("/contract/{contract_id}/file/latest")
async def latest_file(contract_id: UUID, user: Member, service: Service) -> Response:
    """The contract as it is now, as a PDF: the upload with every saved edit in it (the upload itself, at /file,
    stays as it was). One per version, so it can be cached."""
    data, file_name = await service.latest_file(user, contract_id)
    return Response(data, media_type="application/pdf", headers={
        "Content-Disposition": f"inline; filename*=UTF-8''{quote(file_name)}",
        "Cache-Control": "private, max-age=31536000, immutable",
    })


@router.get("/contract/{contract_id}/images/{name}")
async def contract_image(contract_id: UUID, name: str, user: Member, service: Service) -> Response:
    """A picture the contract's document shows (a logo, a stamp). Its name changes with its content, so cache it."""
    data, content_type = await service.image(user, contract_id, name)
    return Response(data, media_type=content_type, headers={"Cache-Control": "private, max-age=31536000, immutable"})


@router.post("/contract/{contract_id}/images", status_code=201, dependencies=[Depends(limited(UPLOAD))])
async def add_contract_image(contract_id: UUID, file: Annotated[UploadFile, File()], user: Member,
                             service: Service) -> dict[str, str]:
    """Stores a picture added in the editor (PNG, JPEG, GIF or WebP, up to 10 MB); returns its `src`."""
    data = await file.read(MAX_IMAGE_BYTES + 1)
    if len(data) > MAX_IMAGE_BYTES:
        raise AppError(413, "The picture is too large (max 10 MB)")
    return {"src": await service.add_image(user, contract_id, data)}


@router.get("/contract/{contract_id}/export.pdf")
async def export_pdf(contract_id: UUID, user: Member, service: Service) -> Response:
    name, data = await service.export_pdf(user, contract_id)
    return Response(
        data, media_type="application/pdf",
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quote(name)}.pdf"},
    )

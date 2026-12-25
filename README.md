# diffcheck

계약서 조항 비교·협상 회차 관리·본문/특약 대응 검토용 **오프라인 프로토타입**입니다. 법률 판단을 자동 확정하지 않습니다.

## 바로 실행

`experiments/timemachine/timemachine.html`을 내려받아 최신 Chrome/Edge에서 여세요. 설치·Python·인터넷 연결이 필요 없습니다. JSZip과 필요한 코드는 모두 파일 안에 포함되어 있습니다.

- HWPX/DOCX 또는 텍스트로 회차 추가
- 원문 전체와 조 번호 보존, 서문·표지와 조문의 변경 비교, Word 대비표/검토본 출력
- 본문↔특약 명시 인용·유사도 후보 구분, 1:N 수동 연결
- 브라우저 자동저장 + `작업 파일 저장` / `작업 복원`

**중요:** 자동저장은 현재 브라우저/파일 위치에 한정됩니다. 저장 불가·용량 초과 시 화면에 표시합니다. 중요한 작업은 JSON 파일로 백업하세요. 공유 PC에 평문 계약내용이 남을 수 있습니다.

## 개발·테스트

Node.js 22 이상, 외부 패키지 설치 없이:

```sh
node experiments/timemachine/build.cjs
node --test experiments/timemachine/tests/*.test.cjs
```

Python 표준 라이브러리만 사용하는 동등 빌드 `build.py`도 있습니다. 핵심 로직의 단일 기준은 `src/core.js`입니다.

## 검증 범위와 한계

- 공개 계약 원문 3종·106개 조문에 대해 제목/본문/경계/해시 회귀 테스트를 둡니다. 상세: [공개 원문 검증](docs/VALIDATION-2026-09-22.md).
- 협상 회차와 특약 샘플은 합성입니다. 실제 사업장 특약·협상 전후 쌍의 인수 검증은 미완료입니다.
- HWP/PDF/OCR은 미지원입니다. HWPX/DOCX는 텍스트 추출이며 원본 서식·표 구조·수정 이력을 그대로 유지하지 않습니다. DOCX의 머리말·꼬리말·각주는 읽지 않으므로 비교하지 않습니다.
- 출력 문서는 검토용 재구성본입니다. 실제 Microsoft Word의 시각적 렌더링은 별도 확인해야 합니다.
- React/FastAPI/SQLite 기반 정식 제품 설계는 향후 계획이며 현재 구현과 구분합니다.

[프로토타입 설명](experiments/timemachine/README.md) · [수정 내역](docs/CHANGELOG-2026-12-25.md) · [이전 수정 내역](docs/CHANGELOG-2026-09-23.md) · [기존 설계](docs/DESIGN-DRAFT.md)

## 기존 Cloudflare 빌드 연동

`wrangler.jsonc`의 커스텀 빌드가 `dist/index.html`만 생성합니다. 기존 `npx wrangler versions upload` 설정에서 저장소 원문·테스트 자료를 배포하지 않습니다. 버전 업로드와 운영 트래픽 전환은 별도이며, 운영 전환은 수행하지 않았습니다.

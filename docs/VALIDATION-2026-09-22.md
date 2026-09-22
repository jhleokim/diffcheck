# 공개 계약 원문 독립 검증 (2026-09-22)

## 2026-09-23 후속 검증

중첩 괄호 조 제목을 균형 파싱하도록 수정했습니다. 공개 원문 테스트 **12/12 통과**를 재확인했습니다. 아래 최초 실패 기록은 문제를 발견한 이력으로 유지합니다. 최신 구현·브라우저 검증은 [수정 내역](CHANGELOG-2026-09-23.md)을 참고하세요.

## 범위와 결과

기존 저장소에 수록된 실제 공개 계약 PDF 3종에서 **106개 조항**을 검증한다. 협상안을 생성해 원본이라고 부르거나 기존 합성 특약을 실물 특약으로 재분류하지 않았다.

| 원문 | PDF 페이지 | 정확한 본문 조 수 | 최장 조문 본문 길이(UTF-16, trim) |
|---|---:|---:|---:|
| 민간건설공사 표준도급계약서 | 17 | 43 | 1,474 |
| 한국토지신탁 토지신탁계약서(관리형) | 25 | 35 | 1,370 |
| 우리자산신탁 부동산담보신탁계약서 | 14 | 28 | 1,029 |

**건설 표준계약서는 제1조~제42조에 제22조의2가 추가되어 43개**이다. 임의로 제43조를 생성하거나 조 번호를 다시 붙이지 않았다.

최초 실행: **12개 테스트 중 9개 통과, 3개 실패**. 실패 3건의 공통 원인은 실제 우리자산신탁 제13조 제목 `채권(채무) 상환의 정의`의 중첩 괄호다. 당시 `core.js`는 `채권(채무`까지만 제목으로 읽어 본문 시작 위치도 8자 앞당겼다. 이 테스트는 실패를 숨기거나 기대값을 버그에 맞추지 않는다. 코어 담당자가 괄호 균형 파싱을 수정한 후 다시 실행해야 한다. 이 기록은 최초 관찰 시점의 결과이며, 이후 수정 상태는 최신 실행 결과로 확인한다.

## 독립 기대값과 보존 검증

- `experiments/timemachine/tests/public-contracts.test.cjs`
- `experiments/timemachine/tests/fixtures/public-contracts.manifest.json`
- 같은 fixtures 폴더의 `construction-public.txt`, `ktrust-public.txt`, `wooriat-public.txt`

기대값은 `core.js` 결과로 생성하지 않았다. PDF와 기존 원문 추출본에서 조 제목을 별도로 확인하고 경계 위치를 동결했다. 특히 중첩 괄호 제목은 직접 확인해 완전한 제목과 경계를 기록했다. 매 실행 때 동적으로 파서 출력에서 기대값을 재생성하지 않는다.

각 원문의 전체 조 제목 목록, 정확한 조 개수, 모든 조문의 시작/끝/본문 시작 위치, 본문 전체 SHA-256, 길이와 마지막 120자를 고정한다. 전체 원문 재결합 일치도 확인한다. 세 문서 모두 실제 900자 초과 조문을 포함하므로 기존 `match_test.py`의 기본 900자 제한 같은 절단을 탐지한다. 본문 해시는 앞뒤 공백만 trim하며 중간 공백과 줄바꿈은 보존한다.

본문 fixture는 법률내용을 합성하지 않은 **명시적 본문 발췌본**이다. 건설 PDF는 `aside.pdf.extractText`로 17페이지 전체를 새로 추출하고 제1조 앞 표지 및 독립된 인쇄 쪽수 줄을 제외했다. CRLF는 LF로 통일했다. 신탁 2종은 저장소의 pdfplumber `.txt`에서 제1조부터 서명부 도입 문장 `이 신탁계약을 증명하기 위해` 직전까지 발췌했다. 새 PDF 추출로 페이지 수와 본문을 대조했으며 관리형 제목 목록과 담보신탁 중첩 괄호 제목을 확인했다. 첨부 표·서명란·빈 특약 양식을 본문 끝 조항에 붙이지 않았다.

이는 PDF 렌더링/OCR/표 구조의 전 과정 보증이 아니라 **공개 원문 기반 텍스트 파서 검증**이다. PDF 수식 글리프와 시각적 읽기 순서의 정확성을 보증하지 않는다.

## 원문 정체성과 SHA-256

원본 PDF는 수정하지 않았으며 아래 경로의 바이트를 해시로 고정했다. fixture 및 기존 `.txt` 해시와 조별 해시는 manifest에 별도로 있다.

| 저장소 원본 경로 | SHA-256 |
|---|---|
| `experiments/poc-alignment/minganbuild_standard_contract.pdf` | `f19bae47561a469202deae7bf3be6fcfe21fd4a385f5f8ef32941cd17cec6537` |
| `experiments/cross-document/ktrust_land.pdf` | `c6375fc99c2b2d4f13257e8b70584ff6bcc45dbf008d309c40dff88a0bc868ee` |
| `experiments/cross-document/wooriat_dambo.pdf` | `a224cb3aefe9848190e696b281d29fcc2b1500b578728a74759ba6f6c00eee71` |

기존 출처 기록은 `experiments/poc-alignment/README.md`, `experiments/cross-document/README.md`, `docs/REVIEW-2026-09-11.md`를 읽어 확인했다. 건설 원본은 국가법령정보센터, 신탁 원본은 각 사 공개 약관이라는 기존 저장소 출처 표기를 계승한다. 신탁 2종의 정확한 최초 다운로드 URL은 저장소에 남아 있지 않다. 우리자산신탁 2024-06-05 개정일도 기존 README 기록이며 이번에 별도 인증하지 않았다.

공개 검색에서 동일 제목·내용에 해당하는 국가법령정보센터 2023-09-01 결과를 확인했다:

https://law.go.kr/LSW/flDownload.do?flSeq=132844007&flNm=%5B%EB%B6%99%EC%9E%84%5D+%EB%AF%BC%EA%B0%84%EA%B1%B4%EC%84%A4%EA%B3%B5%EC%82%AC+%ED%91%9C%EC%A4%80%EB%8F%84%EA%B8%89%EA%B3%84%EC%95%BD%EC%84%9C&bylClsCd=200208

이 URL 직접 다운로드는 연결 시간초과로 실패했다. 따라서 원격 파일과 저장소 PDF의 바이트 동일성을 새로 검증했다거나 현행 최신판이라고 주장하지 않는다. 기존 README의 정비사업 표준공사계약서 참고 URL `https://www.molit.go.kr/USR/policyData/m_34681/dtl.jsp?id=4744`도 확인했지만 이번 corpus와 다른 문서이며 corpus 검증 실적으로 계산하지 않는다. 새 HWPX/DOCX 원본은 확보하지 않았다.

## 합성 테스트 및 남은 실무 검증

동일 테스트 파일 마지막 2건은 `SYNTHETIC ONLY`로 분리한 1:N 및 N:1 참조 연결 테스트다. 이들은 그래프 동작 검증이지 실제 특약 문서 검증이 아니다.

**[blocked] 프로젝트별 실제 체결 특약·실제 협상 전후 쌍은 여전히 제공되지 않았다.** 공개 관리형 원본의 `[별첨5] 신탁특약`은 빈 양식이다. 실물 특약을 생성하거나 추정하지 않았다. 따라서 공개 원문 3건 확보가 실제 프로젝트 특약의 법적 우선효·누락 판단 정확도나 실무 인수 완료를 의미하지 않는다. 최소 다음 단계는 적법하게 제공된 비식별 실제 본문/특약 쌍 1건에 대한 사람이 확인한 연결 정답셋이다.

## 재현

일반 환경에서 저장소 루트 기준:

```text
node --test experiments/timemachine/tests/public-contracts.test.cjs
```

현재 Windows 샌드박스에서는 Node의 상위 `C:\` realpath 조회가 제한되어 일반 실행이 실패했다. 파일 접근 범위를 늘리지 않고 다음 방식으로 동일 테스트를 실행했다:

```powershell
$env:VALIDATION_ROOT = '<저장소 절대경로>'
@'
require(process.env.VALIDATION_ROOT + '/experiments/timemachine/tests/public-contracts.test.cjs');
'@ | node --preserve-symlinks --preserve-symlinks-main
```

이번 작업은 새 테스트·fixture·이 문서만 작성했다. 앱·코어·빌드·기존 README·원본 PDF/TXT를 변경하지 않았고 원격 저장소에도 변경하지 않았다.

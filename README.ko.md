# ovote 모의 선거 안내

이 버전은 조직 내부에서 선거 절차를 연습하기 위한 로컬 평가판입니다. 공직선거나 법적 효력이 중요한 결정에 사용하지 마세요. 가상의 주소와 선택지만 쓰세요. 콘솔로 발급하는 인증번호는 메일함 소유권을 검증하지 않습니다.

도서관의 일요일 개관 여부를 묻는 모의투표입니다. 제출 후 **Check bulletin board**를 누르면 접수 코드가 게시판에 있는지 확인할 수 있습니다. 영상에서는 코드를 가렸습니다.

![찬성을 선택하고 암호화된 투표지를 제출한 뒤 게시판에서 접수를 확인하는 과정](docs/media/cast-and-check.gif)

## 설치와 실행

Node.js 24와 pnpm 10.33.1을 준비합니다. Linux에서 better-sqlite3를 컴파일할 때 Python, make, g++가 필요할 수 있습니다. 저장소 최상위에서 실행하세요.

```sh
pnpm install --frozen-lockfile
pnpm demo
```

[로컬 화면](http://127.0.0.1:5173)에서 `admin@example.test`로 로그인합니다. 여섯 자리 인증번호는 터미널에 나옵니다. 이 모드에서는 @example.test 주소만 사용하세요. Ctrl+C로 종료하면 모의 선거가 사라집니다.

여러 날에 걸쳐 시험하려면 [Docker Compose 안내](deploy/compose/README.md)에 따라 `OVOTE_CHAIN_DRIVER=sqlite`로 실행하세요. Docker에서 인증번호는 `docker compose logs -f api`로 확인합니다. SQLite는 운영자가 수정할 수 있는 단일 서버의 로컬 저장소입니다. 독립 기관 간 검증이 필요한 분산 원장의 보안 특성을 제공하지 않습니다.

API와 웹을 따로 실행하려면 [개발 환경 설정](docs/DEVELOPMENT.md)을 참고하세요.

## 모의 선거 한 번 진행하기

1. 관리자 화면에서 **admin → + new agenda**를 선택합니다. 제목과 두 선택지를 입력하고 즉시 시작하려면 시작 시각을 현재보다 조금 앞당깁니다. 화면은 기기의 현지 시간을 사용합니다.
2. 개표 담당자 설정은 기본값인 3명 중 2명으로 둡니다. **generate trustee keys**를 누른 뒤 각 담당자에게 해당 번호와 비밀값을 개별 전달합니다. 각자 자기 값만 보관해야 합니다. 생성 화면을 닫으면 다시 표시할 수 없습니다. 이 연습 방식에서는 관리자가 생성 시 모든 값을 볼 수 있습니다.
3. **create agenda → open agenda detail**을 누릅니다. 유권자 명단에 `reader@example.test`를 추가합니다. CSV를 쓸 때는 한 줄에 주소 하나만 넣고 첫 줄의 email 제목은 생략해도 됩니다. 대소문자까지 일치해야 합니다. 명단을 저장하고 **open voting**을 누르면 명단이 확정됩니다.
4. 새 브라우저 프로필에서 유권자로 로그인합니다. 선택 후 **Prepare encrypted ballot**을 누릅니다. 이 시점에 탭을 닫으면 일회용 자격 정보를 잃을 수 있습니다. **Audit and discard**는 내 선택과 확인용 값을 표시한 뒤 이 투표지를 폐기합니다. 실제 제출하려면 다시 준비하고 **Cast ballot**을 누릅니다.
5. 접수 코드를 개인적으로 보관합니다. 응답을 받지 못했다면 **Check bulletin board**로 먼저 확인합니다. 목록에서 다시 조회할 수 있습니다. 코드는 브라우저 안에서 게시판과 대조하며, 확인 범위는 코드의 존재 여부입니다. 선택 내용이나 집계 정확성까지 증명하지 않습니다.
6. 관리자가 **close voting**을 누릅니다. `first@example.test`, `second@example.test`로 각각 한 번 로그인해 계정을 만듭니다. 관리자는 **admin → users**에서 두 계정의 역할을 trustee로 바꿉니다. 담당자는 다시 로그인한 뒤 **Trustee tools**에서 각자 번호와 비밀값을 입력하고 제출합니다.
7. 관리자는 안건 상세 화면에서 **Refresh submissions → publish tally**를 누릅니다. 유권자는 목록에서 **View results**로 결과를 봅니다.

![제출 전 선택을 확인하고 투표지 제출 또는 검토 후 폐기를 결정하는 화면](docs/media/ballot-review.png)

## 자료 관리와 한계

- 테스트용 화면과 로그에 실제 이메일, 실제 선거의 비밀값, 개인정보를 넣지 마세요. 서버는 연결 IP와 요청 시각을 볼 수 있습니다. 투표 요청에서 로그인 정보를 제외해도 네트워크 수준의 익명성은 보장되지 않습니다.
- SQLite를 백업하려면 API를 완전히 종료한 후 DB와 키가 있는 데이터 디렉터리 전체를 안전한 곳에 복사하세요. 키와 DB가 유출되거나 사라지면 심각한 문제가 생길 수 있습니다. 실행 중인 DB 파일 하나만 복사하지 마세요.
- 서버가 살아 있어도 현재 탭을 잃으면 아직 제출하지 않은 자격 정보는 복구되지 않습니다. 제출 여부가 불분명하면 새 투표지를 만들기 전에 관리자에게 문의하세요.
- 영문 웹 화면과 로컬 인증, SQLite, 메모리 모드를 시험했습니다. 실메일 배달, 실제 Fabric 컨소시엄, 운영 부하와 독립 보안 평가는 별도로 필요합니다.

## 재검증

`pnpm build`, `pnpm typecheck`, `pnpm test`를 실행합니다. Chromium과 Python Playwright가 준비되어 있다면 5173 포트를 비운 뒤 `python tests/browser_rehearsal.py`로 모의 선거를 자동 실행할 수 있습니다. Go 체인코드는 `chaincode/ovote`에서 `go test ./...`로 검사합니다.

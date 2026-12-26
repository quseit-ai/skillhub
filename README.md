# SkillHub

单机构自托管技能与插件商店。团队成员可以提交技能包和插件包、审核版本、浏览说明并下载已发布的条目。前端沿用原管理端的技能库、分类筛选、详情抽屉和审核工作台。每套部署只有一套账号、技能、插件和版本数据。

**商业授权与企业服务**　如需洽谈闭源集成授权、私有化部署、定制开发或技术支持，请联系项目维护者。

## Docker 安装

安装带 Compose 插件的 Docker，确认 `docker compose version` 可用后，在项目根目录执行以下命令。

```sh
cp .env.example .env
```

编辑 `.env`，在 `ADMIN_PASSWORD` 的单引号内填写密码（12–128 个字符），避免 Compose 对 `$` 等字符进行插值。密码中的单引号用 `\'` 转义。将 `ADMIN_EMAIL` 改为管理员邮箱，然后启动服务。

```sh
docker compose up -d --build --wait
```

打开 [技能库](http://127.0.0.1:8080/) 或 [登录页](http://127.0.0.1:8080/login)。默认端口被占用时，修改 `.env` 中的 `PORT` 后重新启动。首次构建会下载基础镜像和依赖，运行时只需要一个容器和一个数据卷。

| 配置 | 用途 |
| --- | --- |
| `ADMIN_EMAIL`、`ADMIN_PASSWORD` | 仅初始化空数据库时创建管理员。后续改密请登录「个人设置」，修改环境变量不会覆盖已有账号。Compose 命令仍要求 `ADMIN_PASSWORD` 非空，请保留 `.env`。 |
| `HUB_NAME` | 技能库首页显示的机构名。 |
| `BIND_ADDRESS`、`PORT` | 默认监听 `127.0.0.1:8080`。需要局域网访问时，可改为主机的局域网地址。 |
| `SECURE_COOKIE` | 通过 HTTPS 反向代理访问时设为 `1`，并为代理配置至少 50 MiB 的上传限制。 |

**可见范围**　任何能访问首页的人都能看到已发布技能的名称、标识、描述、分类、版本和更新时间。正文、文件清单和 ZIP 下载需要登录。若摘要也属内部资料，请限制整个站点的网络访问范围。

## 发布第一个技能

1. 管理员在「成员管理」添加成员，分配初始密码；成员也可在登录页自助注册（密码至少 10 位，需包含大小写字母、数字和符号），需管理员在「成员管理」审批通过后才能登录。
2. 成员把下面的示例保存为 UTF-8 编码的 `SKILL.md`，压缩成 ZIP。文件应位于压缩包根目录或唯一的顶层文件夹中。
3. 在「提交技能」中输入标识 `meeting-notes`，选择 ZIP 并提交。在「我的提交」查看状态和审核意见。
4. 由另一位管理员或技能审核员检查说明和包内文件，再通过或驳回。**禁止自审**，管理员自己上传时请先创建审核员账号。
5. 发布后，在「技能库」打开详情即可下载。更新时沿用标识并递增版本号，审核通过前仍分发旧版。驳回后可修正并重新提交同一版本号。

```markdown
---
name: 会议纪要
description: 从会议记录中提取决议、负责人和截止日期。
version: "1.0.0"
category: office
---

## 使用方法

读取会议记录，按决议、负责人、截止日期整理成表格，缺失的信息标为待确认。
```

- `name` 和 `description` 必填，版本号默认 `0.0.0`。内置分类为 `legal`、`finance`、`education`、`office`、`general`，其他值显示为未分类。
- ZIP 上限 50 MiB，解压后最多 200 MiB、2000 个条目，`SKILL.md` 最多 1 MiB。服务检查路径、格式和完整性，不执行包内代码。发布前请人工检查脚本和敏感内容。
- 同一标识仅原作者或管理员可以更新。管理员可在技能详情下架当前和历史版本，也可停用成员并注销其会话。

## 提交插件

插件与技能共用同一套提交、审核、版本和发布流程：在「提交技能」页切换到「提交插件」（或直接访问 `/console/submit?kind=plugin`），输入标识、选择分类并上传插件包，审核通过后出现在技能与插件库，插件类型由包内清单自动识别。当前支持两种插件：

- **DSH 插件**：`.zip` 或 `pnpm pack` 产出的 `.tgz`，根目录（或唯一顶层目录）的 `package.json` 声明 `dsh.bundle`，或提供 Agent Plugins 1.0 的 `plugin.json`（至少包含一个 `skills/<目录>/SKILL.md` 或 `mcp.json`）。
- **QBuilder 扩展**：`.zip`，根目录 `extension.json`（含 `id`、`name`、`description`、`version`、`author`、`assets`、`capabilities`、`permissions`、`screenshots` 等字段），或桌面端轻量导入包的运行时 `manifest.json`（`extensions` 数组/顶层数组/单条目，且只包含一个扩展）。

服务端会校验清单、路径和声明的资源，剥掉 `package/` 一类外层目录或按扩展 id 归一化 QBuilder 包，并统一转换为 ZIP 存储。技能包与插件包入口不能混用，插件类型与包内清单不一致时会拒绝提交。技能与插件都支持 `GET /api/v1/skills/library?kind=plugin`、`GET /api/v1/hub/public?kind=plugin` 等按类型筛选。

## 数据与运维

账号、会话、版本和 ZIP 内容统一存入命名卷 `skillhub-data` 中的 SQLite 数据库。适合单实例部署。首次安装使用空库，不会连接或导入其他系统的数据。

管理员可在控制台「邮件设置」开启或关闭邮件服务，配置 SMTP 服务器、端口、加密方式、账号密码、发件人及通知邮箱。开启后，注册申请、审批通过或拒绝、新申请待审批等环节会发送对应邮件；未开启时注册页会提示审核结果不会通过邮件通知。

```sh
docker compose ps
docker compose logs --tail=100 skillhub
docker compose down
```

普通 `down` 保留数据卷。**不要在需要保留数据时执行 `docker compose down -v`**。升级前可以在运行中的容器内创建一致性备份，再拷贝到本机。备份含账号及私有技能，请妥善保管。

```sh
docker compose exec -T skillhub python -c "import sqlite3; sqlite3.connect('/data/skillhub.sqlite3').backup(sqlite3.connect('/tmp/backup.sqlite3'))"
docker compose cp skillhub:/tmp/backup.sqlite3 ./backup.sqlite3
```

更新代码后，在同一目录重新执行 `docker compose up -d --build --wait`。健康检查地址为 `/healthz`。

## 本地开发

后端使用 Python 3.13 和 FastAPI。设置与 Docker 相同的管理员环境变量后启动，默认数据目录为 `./data`。

```sh
python3.13 -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt python-dotenv
uvicorn skillhub.main:app --env-file .env
```

前端使用 Node.js 22 和 pnpm 10，在另一个终端运行。Vite 会将 `/api` 转发到本机 8000 端口。

```sh
cd frontend
pnpm install --frozen-lockfile
pnpm dev
```

在根目录运行检查。更新 Python 依赖时编辑 `requirements.in`，使用 `uv pip compile requirements.in -o requirements.txt` 更新锁定版本。

```sh
pip install pytest httpx ruff
python -m pytest -q
ruff check skillhub tests
ruff format --check skillhub tests
pnpm --dir frontend format:check
pnpm --dir frontend test
pnpm --dir frontend build
```

## 许可证

Copyright (c) 2026 SkillHub contributors

SkillHub 采用 [GNU Affero General Public License 第 3 版](LICENSE)（`AGPL-3.0-only`）。遵守协议即可商用。第三方依赖沿用各自的许可证。

如果你修改了 SkillHub 并通过网络提供服务，请按协议第 13 条，在显著位置向所有远程交互用户提供免费获取该修改版本对应源码的方式。分发程序或镜像时，也请遵守协议中关于保留声明和提供对应源码的要求。

根据 AGPLv3 第 7 条，附加条款适用。修改版本必须在适当的法律声明中，以及用户界面所展示的任何显著的“关于”、法律、页脚或署名位置，保留作者署名声明 “前端设计与开发由 QUSEIT SKILLHUB 贡献者完成”。

如果你的产品或服务无法遵守上述开源条款，请联系项目维护者 skillhub@quseit.com 洽谈单独的商业授权。

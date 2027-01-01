# <img src="public/document.png" width="42" height="42" align="absmiddle" alt=""> Document · 个人档案馆

在自己的 NAS 上管理证书、聘书、合同和重要文件。支持按年份、类型、级别和等次组合筛选，自动生成 PDF 首页预览。

![Document 档案卡片视图，图中为虚构示例](docs/preview.png)

[下载安装包](https://github.com/HIT-CGF/Document/releases/latest/download/Document.zip) · [手机界面](docs/mobile.png) · [MIT 许可证](LICENSE)

使用 Node.js 24 自带的 SQLite，无需单独安装数据库。首次启动需要 Docker 能拉取 node:24-alpine，运行时无需外部网站、字体或在线 API。

## 在绿联 NAS 上安装

Compose 项目名使用小写 `document`，服务名、容器名和安装目录名为 `Document`，默认端口为 18626。请勿将新安装包直接覆盖到正在运行的实例。

1. 在绿联 NAS 安装并启动 Docker 套件。将压缩包解压到独立目录，例如 docker/Document。确认该目录直接包含 docker-compose.yaml、server.mjs 和 public 文件夹。不要只上传 YAML。
2. 在项目目录创建 `data` 文件夹。默认运行身份为 UID 1000、GID 10。请确保该账号拥有此目录，并能读取程序文件。其他环境可按实际账号修改 Compose 的 `user`。容器启动时会将数据目录权限设为 700。
3. 在 Docker 的项目管理中新建项目，项目名称填小写 `document`，项目路径选上面的解压目录，使用目录中的 docker-compose.yaml。若需要手动填写配置，将该文件内容完整复制到编辑框。启动项目。
4. 如果已在 NAS 终端进入上述项目目录，也可以执行 `docker compose -p document up -d`。用 `docker compose -p document ps` 查看运行状态。
5. 从局域网打开 `http://NAS局域网IP:18626`。如端口冲突，仅修改配置中 18626:18626 左边的数字，重新部署后按新端口访问。
6. 公开安装包默认需要登录。如果已启用免登录模式，跳过此步。在绿联文件管理中打开项目目录下的 data/initial-password.txt。复制初始口令，在首次设置页面填写并设置私人密码（8 至 128 位）。完成后初始口令即失效，可删除该文本。若普通账号不能读取，请用有该目录管理权限的账号查看。
7. 证书可能含有个人信息。请限制项目目录的共享权限。默认 HTTP 仅建议用于可信内网，勿直接转发到公网。容器重启或登录满 24 小时后需要重新登录。

## 使用

- 默认分类包含个人竞赛证书、团体竞赛证书、个人荣誉证书、团体荣誉证书、聘书、资格证书、培训证书、合同、录取通知书、毕业证书、重要文件、讲稿、献血证、准考证和其他。
- 合同按签订日期、录取通知书按录取日期、毕业证书按毕业日期、重要文件按文件日期归档。筛选年份对应这些日期。合同可另填到期日期。这些档案和讲稿、献血证、准考证默认隐藏空白的级别和等次，已填写的数据仍保留。
- 可从侧栏选定分类后点击「添加档案」，自动填入该类型。旧版数据无需迁移。

- 添加档案时，名称、档案日期和类型必填。类型、级别、获奖等次都支持自行输入，保存后可作为筛选条件。聘书可不填获奖等次。
- 每条记录可附一份 20 MB 以内的 JPEG、PNG、WebP 或 PDF。多页证书请合成一个 PDF。图片显示缩略图，PDF 由 NAS 本地生成首页预览，点击详情中的预览可打开完整原件。加密、损坏或渲染超时的 PDF 以及无原件的档案显示分类封面。点击卡片查看详情、打开或下载原件、编辑或删除。
- 选择年份、类型、级别、等次可叠加搜索条件。侧栏可查看收藏、未来 30 天内到期和已到期记录。到期提示仅在应用内显示。按到期日排序时，未填写日期的排在最后。
- 导出当前清单生成 UTF-8 CSV，仅包含筛选后的文字字段，不含原件。手机从左上角菜单进入导出。
- 所有记录、原件和账号都保存在 data 目录。备份前停止项目，复制整个 data 到安全位置后再启动。恢复时先停机，保留现有目录副本，放回备份的 data 后重新启动。升级时保留 data。
- 若容器启动失败，检查镜像下载、端口占用、项目路径和 data 写入权限。健康检查路径为 /health。

## 本机试用

安装 Node.js 24.19 或更新的 24.x，在项目目录运行 `node server.mjs`，浏览器访问 http://127.0.0.1:18626 。默认仅监听本机，按上述步骤设置密码。本机 data 和 NAS 的 data 相互独立。



## 可选的免登录模式

在 data 目录中新建 no-login.txt 即可启用，刷新页面生效。所有能访问该服务的人都能查看、下载、编辑和删除档案。仅在可信内网使用。将此文件改名为 login-required.txt 后刷新即可恢复密码登录，原账号保留。


## 许可证与依赖

项目原创代码采用 [MIT 许可证](LICENSE)。第三方组件按各自许可分发。

- [Lucide](https://lucide.dev/) 图标的许可声明在 `public/app.js` 文件开头。
- PDF 预览使用 [@hyzyla/pdfium](https://github.com/hyzyla/pdfium) 及 [jpeg-js](https://github.com/jpeg-js/jpeg-js)。许可声明见 [pdf-licenses.txt](public/pdf-licenses.txt)。
- `public/pdfium.cjs` 和 `public/pdfium.wasm` 来自 @hyzyla/pdfium 2.1.13 的 dist 目录，`public/jpeg.cjs` 来自 jpeg-js 0.4.4 的 lib/encoder.js。部署时无需安装 npm 依赖。

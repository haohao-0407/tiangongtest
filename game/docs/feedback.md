# Engine / SDK feedback

- 2026-11-30 / Engine 0.5.0 / Windows：验收 UI 特效时，独立 `project play --require-ui --headless true --backend auto` 在游戏开放输入前再次报 `material-artifact-conflict`（`dimension: receipt`，两个着色器摘要相同，堆栈位于 `AssetRegistry.prepareSourcePrograms` 与 `assets/voxel/runtime.ts`）。同一工作树的常驻硬件 `dev` 实例报告 `ready`。此次 UI 改动未调整材质或其加载流程。

- 2026-11-26 / Engine 0.5.0。将原先含 22 个网格的 `villagers.glb` 替换为只含一个网格的 GLB 后，`asset import` 更新了子资源清单和覆盖描述，但保留了已移除网格的 `sourceOverrides`。随后 `project play` 报告 `pack-malformed-meta` 和 `unknown-source-key`。删除失效覆盖后可以沿用原场景和剩余子资源的 GUID。

- 2026-11-20 / Engine 0.5.0。为三个动物网格另行导入 glTF 顶点色材质后，生产构建成功，但 `project play` 在首帧前报告 `material-artifact-conflict`，冲突字段为 `receipt`，两个着色器摘要相同。动物 GLB 改为只导出网格和 `COLOR_0`，实例复用游戏已有的白色标准材质后，浏览器成功进入地图。

- 2026-11-19 / Engine 0.5.0 的 glTF 导入器为多场景 GLB 生成了不同的场景 GUID，但 `importSceneSubAsset` 构建各场景时都取了 `doc.defaultSceneIndex`。在游戏里实例化三套不同编号的居民场景，显示的都是第一套网格。人物资源改用一个骨架场景，并按造型给实例的 `MeshFilter` 绑定对应的已导入网格。

- 2026-11-16 / ForgeAX MCP 0.4.2 / Windows：将独立本地副本完整绑定至已发布 Engine/SDK 0.5.0 后，真实 MCP 构建通过，但启动 Preview 返回 `preview_process_identity_unavailable`。插件 `processStartIdentity()` 只读取 Linux `/proc/<pid>/stat` 或运行 Unix `ps -o lstart= -p <pid>`，没有 Windows 实现。本地适配增加 Windows PowerShell `Get-Process.StartTime` 的 UTC ticks 查询；不移除进程启动身份、Engine commit、构建摘要或 Preview 归属校验。原 npm 插件和引擎源码不修改；本地脚本、验证范围与回退方法见 `forgeax-plugin-0.5.0.md`。

- 2026-11-14 / Engine 0.5.0 升级：官方 MCP 插件 0.4.2 的 `forgeax_run_current_game` 仍返回 `engine_release_mismatch: game declares @forgeax/engine=0.5.0, expected 0.4.8`。插件未发布匹配版本，保留原插件配置；0.5.0 的检查与浏览器验收使用项目安装的同版本官方 CLI，不能声称 MCP Preview 已通过。

- 2026-11-14 / Engine 0.5.0 官方依赖：`pnpm peers check` 报告 DeepSeek Harness 的 `dsh-agent`、`dsh-llm`、`dsh-session` 安装为 `0.1.0-rc.6`，而部分 `dsh-user-approval`、`dsh-tools`、`dsh-system-prompt` 依赖要求 `^0.1.0-rc.8`。未改写引擎随包依赖或添加覆盖；项目 TypeScript、105 项测试和浏览器构建通过。该警告不等于这些 Harness 功能已验证，游戏运行证据单独记录在 `validation.md`。

- 2026-11-14 / ForgeAX MCP 插件：`forgeax_run_current_game({target_dir:'D:\\tiangongtest\\game'})` 返回 `engine_release_mismatch`，插件要求 Engine 0.4.8，当前游戏声明并安装 0.4.19。使用项目已安装的 0.4.19 官方 CLI 完成 `project check/test/play` 和 `dev status/look`，没有降级游戏或替换 SDK；MCP Preview 调用本身未成功。

- 2026-11-11 / SDK View 0.4.19 / Windows 普通账户：独立 View Host 启动在 `engine-devkit/backend` 对 `compiled/node_modules` 调用 `symlink(..., 'dir')` 时返回 EPERM。使用工作区 `tools/forgeax-view-windows.cjs` 的启动进程级兼容处理，只对指定 View 依赖和指定 workspace 下 `session-*/compiled/node_modules` 的 EPERM 回退为 Windows junction；SDK 文件及系统开发者模式均不修改。实际 backend 已返回 ready，原始错误保留在 D 盘临时目录的 backend.log。

- 2026-11-11 / SDK 0.4.19 / pnpm 12.15.0：模板没有声明 `packages`，pnpm 安装记录默认为 `["."]`，而 `project check` 的依赖闭包检查把省略配置当作 `[]`，返回 `project-pnpm-workspace-state-stale`。在源码 `pnpm-workspace.yaml` 显式声明唯一根包 `packages: ['.']`，与实际单包工程保持一致；不修改安装记录或 SDK。

- 2026-11-10 / SDK 0.4.19 / Windows：`project new D:\tiangongtest --template game-3d --json` 在空的现有工作目录返回 `project-create-failed`, reason `EPERM: operation not permitted, mkdir 'D:\'`。同一官方命令以 `D:\tiangongtest\game` 为目标成功。采用工作区内子目录，未修改 SDK。

- 2026-11-19 / Engine 0.5.0 / glTF 透明裁剪：glTF `MASK` 默认材质的 `alphaCutoff` 为 0.5，`alphaMode` 为 0（保留采样 Alpha）。在 WebGPU 浏览器以相同机位测试，FXAA、关闭抗锯齿和 TAA 都能复现叶片剪影上的亮边。仅将材质输出模式置为 1（通过裁剪后输出不透明）即可消除亮边，透明区域与阴影轮廓仍正常。项目在加载作物网格时应用该设置，原贴图、采样器和深度写入沿用导入结果。

- 2026-11-19 / Engine 0.5.0 / Windows UI 资源热更新：修改 `assets/guide.ui.html` 和 `assets/guide.ui.css` 后，两次 `project play --require-ui` 启动均在加载 `ui/guide` 时返回 `asset-package-invalid`，原因是 `publication generation`。`asset inspect` 仍能解析原 GUID。项目撤回这两处资源变动，使用已有 UI 插件挂载破坏进度控件。
  - 2026-11-30 在规划热力图验收中复现。复用工作区构建缓存的独立副本在 `homestead/ui` 加载 `ui/guide` 时报告同一错误。改用全新副本和独立缓存后，`project play --require-ui` 成功进入地图。
  - 2026-11-30 在 UI 特效验收中，只追加 `assets/guide.ui.css` 也复现了错误。新增动效的样式由现有前端组件在挂载时添加，卸载时移除。
  - 2026-12-04 在共享工作区和 `484cb87` 的独立副本中复现 `asset-package-invalid: publication generation`。正式构建指出 `assets/guide.ui.css` 的货架规则使用了便携 UI 样式不支持的 `scrollbar-width` 和 `text-overflow`。货架细滚动条移到浏览器样式，名称改用普通换行。Pages 构建和产物校验通过。修正样式后，规划回放通过，上游交互回放也完成了进入游戏、交互和刷新验证。

- 2026-11-19 / Engine 0.5.0、本地 ForgeAX 插件。在已有静态 Preview 运行时重新构建，构建成功，`forgeax_run_current_game` 和 `forgeax-game preview stop` 均返回 `preview_ownership_unverified: preview_static_digest_mismatch`。状态查询确认原进程的启动身份仍匹配。插件的静态服务回退检查将当前提供的 forgeax-dist.json 摘要与启动时记录的摘要比较，构建更新后两者可能不同。

- 2026-11-24 / ForgeAX View：场景树翻到第二页（offset = 1000）时，View 前端将 revision 写成字符串（例如 `"1582"`）；`scene.tree.get` 接口要求整数，返回 `view-workspace-invalid-args`，第二页无法加载。该请求属于场景树读取，和 PNG 导入是不同流程。

- 2026-12-06 / Engine 0.5.0 / Windows：现有 Dev 预览打开时，新素材的 `project play` 启动先报告素材源码版本冲突。源码已停止修改后重试，返回 `commit-failed` 和 `source-package-ddc-failed`，详情为 `DDC lifecycle commit returned stale`。在采用同一 SDK 的独立源码副本中，`asset-integration-playthrough.mjs` 通过，原预览和缓存得以保留。

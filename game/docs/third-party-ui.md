# 开屏源码来源

开屏移植自 Antoine Wodniack 的 [AW 2025 Portfolio](https://github.com/AntoineW/AW-2025-Portfolio)，固定在提交 `c33251d9337d21a957955afdcc2c9dbb41c67aba`。原作使用 [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/)；原仓库的[许可说明](https://github.com/AntoineW/AW-2025-Portfolio/blob/c33251d9337d21a957955afdcc2c9dbb41c67aba/LICENSE.md)适用于移植部分。

- [SCTA.astro](https://github.com/AntoineW/AW-2025-Portfolio/blob/c33251d9337d21a957955afdcc2c9dbb41c67aba/src/components/SCTA.astro)：保留 GO 圆钮、圆形悬停揭幕、SVG 网格的点阵与弹簧波纹算法。

改动：移入天工现有的 HTML/CSS 界面，把 Astro/GSAP 的绑定改为浏览器原生 API，红色换为 `#57FF8C`，悬停文案改为 `LET’S PLAY`，加入「森」「屿」、项目原有方块云和游戏进场逻辑。未使用原站的个人标志。没有加载原站的外部脚本、站点链接或字体文件。该改编供非商业使用；若计划商业使用，需另获授权。

## 游戏内 UI 特效参考

- [Material Web Ripple](https://github.com/material-components/material-web/blob/main/ripple/internal/ripple.ts)：按压反馈从点击点向外扩散，键盘操作从控件中心扩散。森屿实现了自己的水纹和回声光圈。
- [Aceternity UI Glare Card](https://ui.aceternity.com/components/glare-card)：光斑跟随鼠标位置。森屿实现了自己的浅绿和暖米色光斑，用于卡片和格子。

这里只借鉴交互效果，没有复制组件代码、素材或引入网站依赖。面板标题扫光、确认操作的叶片露珠和底栏选中粒子均在项目内实现。底栏图标内的波浪按选中状态向上填充绿色或黑色。

### 明日方舟官网

- [官网公开前端脚本](https://web.hycdn.cn/arknights/official/_next/static/chunks/app/page-a96c46ff52d96bd7.js)：世界观条目切换按前进或后退决定文字入场方向；详情标题、中英文名和介绍分批入场。森屿将其转化为栏目方向揭幕（FX-01、FX-02）、居民信息错峰入场（FX-06）和优先级选项依次亮相（FX-08）。
- [官网公开样式](https://web.hycdn.cn/arknights/official/_next/static/css/6aed155137c3fe93.css)：栏目激活样式使用淡去的亮面作强调，悬停改变边框和明暗。森屿据此设计了卡片角标（FX-03）、建筑选中亮光（FX-04）和仓库右键亮光（FX-05）。
- 集市日历的晨光（FX-07）和设置的勾选反馈（FX-09）是森屿自己的变化。全部效果由项目内 HTML、CSS 和浏览器动画实现，无需加载官网代码或素材。

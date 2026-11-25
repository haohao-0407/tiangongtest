# 开屏源码来源

开屏移植自 Antoine Wodniack 的 [AW 2025 Portfolio](https://github.com/AntoineW/AW-2025-Portfolio)，固定在提交 `c33251d9337d21a957955afdcc2c9dbb41c67aba`。原作使用 [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/)；原仓库的[许可说明](https://github.com/AntoineW/AW-2025-Portfolio/blob/c33251d9337d21a957955afdcc2c9dbb41c67aba/LICENSE.md)适用于移植部分。

- [SCTA.astro](https://github.com/AntoineW/AW-2025-Portfolio/blob/c33251d9337d21a957955afdcc2c9dbb41c67aba/src/components/SCTA.astro)：保留 GO 圆钮、圆形悬停揭幕、SVG 网格的点阵与弹簧波纹算法。

改动：移入天工现有的 HTML/CSS 界面，把 Astro/GSAP 的绑定改为浏览器原生 API，红色换为 `#57FF8C`，悬停文案改为 `LET’S PLAY`，加入「森」「屿」、项目原有方块云和游戏进场逻辑。未使用原站的个人标志。没有加载原站的外部脚本、站点链接或字体文件。该改编供非商业使用；若计划商业使用，需另获授权。

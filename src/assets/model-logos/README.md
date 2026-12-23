# 模型 logo

由 `src/components/common/ModelMark.vue` 引用，文件名（去掉 `.svg` / `.png` 扩展名）为后端引擎代码（Google AI Mode / AI Overview 共用 `google.svg`）。所有 logo 均随前端打包，运行时不请求外部图标地址。

除豆包外的来源：[`@lobehub/icons-static-svg`](https://www.npmjs.com/package/@lobehub/icons-static-svg) 1.95.1（MIT），有彩色版时取 `*-color.svg`。

| 文件                | 上游文件                                                                                                                               | 改动                                                                                   |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| chatgpt.svg         | openai.svg                                                                                                                             | 无（单色，`currentColor`，在 `<img>` 中渲染为黑色）                                    |
| doubao.png          | 豆包官网 doubao.com 的 128×128 favicon：`lf-flow-web-cdn.doubao.com/obj/flow-doubao/favicon/new-doubao/128x128.png`（2026-10-21 下载） | 无（128×128 RGBA PNG，自带浅蓝圆底、四角透明；`ModelMark` 将其铺满圆形，不套白底描边） |
| deepseek.svg        | deepseek-color.svg                                                                                                                     | 无                                                                                     |
| kimi.svg            | kimi-color.svg                                                                                                                         | 字形 `#fff` 改为 `#000`，适配白底                                                      |
| tencent_yuanbao.svg | yuanbao-color.svg                                                                                                                      | 无                                                                                     |
| copilot.svg         | copilot-color.svg                                                                                                                      | 无                                                                                     |
| google.svg          | google-color.svg                                                                                                                       | 无                                                                                     |
| gemini.svg          | gemini-color.svg                                                                                                                       | 无                                                                                     |
| perplexity.svg      | perplexity-color.svg                                                                                                                   | 无                                                                                     |
| qwen.svg            | qwen-color.svg                                                                                                                         | 无                                                                                     |
| ernie.svg           | wenxin-color.svg                                                                                                                       | 无                                                                                     |
| zhipu_qingyan.svg   | zhipu-color.svg                                                                                                                        | 无                                                                                     |

`doubao.png` 为豆包 App 的官方图标（豆包商标），替换了此前 `@lobehub` 的抽象标识 `doubao-color.svg`。各 logo 为对应厂商商标，仅用于标识所监测的模型。

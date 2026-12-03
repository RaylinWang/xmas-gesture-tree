# 圣诞手势树 · Xmas Gesture Tree

对着摄像头做手势，控制一棵霓虹光绘风格的 3D 粒子圣诞树。这是一个纯前端网页，打开就能玩，不用安装任何东西。

- 在线体验：https://xmas-gesture-tree.github.io/
- 录屏模式：https://xmas-gesture-tree.github.io/?rec （画面比例跟随浏览器窗口，竖屏横屏都行）

推荐用电脑上的 Chrome 打开，第一次会请求摄像头权限。

## 玩法

开场：先**握拳**蓄力，满屏星光会聚成一颗能量球；再**张开手掌**，能量球炸开，旋成一棵圣诞树，从下往上自动点灯。

点亮之后：

| 手势 | 效果 | 键盘 |
| --- | --- | --- |
| ✊ 握拳 | 回到圣诞树 | 1 |
| 🖐️ 张开手掌 | 散开成霓虹轨道，照片围着转 | 2 |
| ☝️ 伸出食指 | 指尖拖出一串星光 | 移动鼠标 |
| ✌️ 比耶 | 变成霓虹爱心 | 3 |
| 👌 OK | 变成水晶球，晃手下雪 | 4 |
| 👍 点赞 | 抽出一张照片 | 5 |
| 🤙 比六 | 放烟花，一直比着就一直放 | 6 |

其他按键：空格（开场蓄力，之后在树和散开之间切换）、R 重新开场、H 隐藏界面、F 显示帧率和手势识别读数。拖动画面可以旋转，滚轮缩放。

没有摄像头也能玩：开场时点「先用鼠标体验」，用上面的按键操作。

## 功能

- 7 个单手手势，开场有蓄力和点灯动画
- 可以把自己的照片挂到树上（最多 14 张），也可以直接把图片拖进页面
- 烟花和音效全部由代码实时生成，没有背景音乐
- 录屏模式（网址加 `?rec`）：整个窗口就是录屏画面，比例跟随窗口。竖屏时上面是摄像头、下面是圣诞树，横屏时左边摄像头、右边圣诞树，不显示任何文字和按钮
- 电脑性能不够时自动降低清晰度，保持流畅

## 隐私

手势识别用 MediaPipe 在你自己的浏览器里完成。摄像头画面和你选的照片都不会上传到任何地方，照片只存在这台电脑的浏览器里。

## 在自己电脑上运行

1. 下载代码：在本页点 **Code → Download ZIP** 后解压，或者 `git clone`。
2. 在文件夹里启动一个本地服务：
   - macOS：双击 `启动圣诞树.command`，它会自动打开浏览器。系统提示"无法验证开发者"时，右键这个文件选「打开」。
   - 任何系统：在文件夹里打开终端，运行 `python3 -m http.server 8765`（Windows 用 `py -m http.server 8765`）。
3. 用 Chrome 打开 http://localhost:8765 。

不能直接双击 `index.html`：浏览器不允许 `file://` 页面使用摄像头。页面需要联网，three.js 和手势模型从 npmmirror 加载，国内国外都能访问。

## 部署成你自己的公开链接

1. 点右上角 **Fork**，把仓库复制到你的账号下。
2. 在你的仓库里打开 **Settings → Pages**，Source 选 **Deploy from a branch**，分支选 `main`、目录选 `/ (root)`，保存。
3. 过一两分钟，页面会出现在 `https://你的用户名.github.io/仓库名/`。仓库名可以先在 Settings 里改短一点，比如 `xmas-tree`。

也可以放到任何支持 HTTPS 的静态托管（Vercel、Netlify、Cloudflare Pages 等）。摄像头只能在 HTTPS 或 localhost 下使用。

## 自己改

整个项目只有两个文件：`index.html`（界面和样式）和 `main.js`（全部逻辑），没有构建步骤，改完刷新页面就能看到。

| 想改什么 | 在 `main.js` 里找 |
| --- | --- |
| 三条灯管的颜色 | `NEON_STRANDS` |
| 螺旋圈数 | `SPIRAL_TURNS` |
| 灯管粗细 | `TUBE`，以及着色器里 `tubeT` 前面的倍数 |
| 粒子数量 | `COUNT` |
| 手势识别阈值 | `classify()`，先按 F 看读数再调 |
| 默认照片卡片 | `PAINTERS` |

想让 AI 从零做出同样的效果，可以看 [复刻提示词.md](复刻提示词.md)，或者下载排好版的 [复刻提示词.pdf](复刻提示词.pdf)（A4，10 页，内容相同，方便打印和转发）。

## 技术

- [three.js](https://threejs.org/) 0.160：粒子、泛光后期
- [MediaPipe Hands](https://github.com/google-ai-edge/mediapipe) 0.4：手部 21 个关键点
- Web Audio API：音效
- IndexedDB：在本机保存自选照片

## English

Control a neon particle Christmas tree with hand gestures through your webcam. Everything runs in the browser; the camera image and your photos never leave your computer.

- Live demo: https://xmas-gesture-tree.github.io/ (add `?rec` for a recording layout that follows the window shape: camera above the tree in portrait, beside it in landscape)
- Gestures: fist (charge, then tree), open palm (release, then scatter), index finger (sparkle trail), victory (heart), OK (snow globe), thumbs up (pick a photo), "six" / shaka (fireworks). Keys 1–6 do the same without a camera.
- Run locally: serve the folder with `python3 -m http.server 8765` and open http://localhost:8765 in Chrome. Opening `index.html` directly will not work because browsers block the camera on `file://`.
- Two files, no build step: `index.html` and `main.js`. Built with three.js 0.160 and MediaPipe Hands 0.4.

## 许可 License

[MIT](LICENSE)：任何人都可以免费使用、修改、分发，包括商用，保留版权声明即可。

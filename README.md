# 视频生成工作台

上传图片、MP4 或音频，输入可选的画面描述，选择比例、分辨率和时长。单段使用 MiniMax H3 V2，16–35 秒会分成多个镜头并通过 FFmpeg 合并为 MP4。多镜头独立生成，镜头之间可能有可见剪辑。访问记录保存在浏览器，已完成视频保存在服务端的 data 目录。

## 本地运行

需要 Node.js 22 及 FFmpeg。复制 .env.example 为 .env，在本机填写 MINIMAX_API_KEY 和 WORKBENCH_CODE，执行 npm start，然后打开 http://localhost:8787。国际版密钥使用 MINIMAX_REGION=global。可使用 Dockerfile 构建运行。

## 发布

[在 Render 部署生成服务](https://render.com/deploy?repo=https%3A%2F%2Fgithub.com%2Fsxie738-bot%2Fminimax-video-workbench)

GitHub Pages 可以用于公开界面预览。完整生成服务需要运行仓库的 Docker 镜像，例如在 Render 创建 Blueprint，选中此仓库，再在部署界面填入 MINIMAX_API_KEY 和 WORKBENCH_CODE。分享完整服务的 HTTPS 网址与访问码即可使用。

如果明确希望匿名访客使用，设置 PUBLIC_GENERATION=1 并移除 WORKBENCH_CODE。DAILY_SEGMENT_LIMIT 限制全站每天可提交的镜头数，按 UTC 结算。长视频会占用两个或三个镜头额度。生产服务应把持久化磁盘挂载到容器的 /app/data，以保留已完成视频和额度。运行中的任务在进程重启后需要重新提交。

API 文档见 https://platform.minimax.io/docs/api-reference/video-generation-v2-create 。

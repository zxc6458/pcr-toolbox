# 第三方协议与署名

本插件的账号登录与游戏会话逻辑参考了以下公开项目，仅依据其公开协议/资料重新实现，不包含其图形界面或其他非协议素材：

- [cofedream/pcr-login-tools](https://github.com/cofedream/pcr-login-tools)：MIT License，Copyright (c) 2026 cofedream。B 站游戏 SDK 账号密码登录流程、请求签名、验证码回传、游戏服务器 AES-256-CBC / msgpack 会话与登录顺序；`pcr_auth.py`、`pcr_game.py` 的协议实现参考了它。
- [cc004/autopcr](https://github.com/cc004/autopcr)：B 站 SDK 设备指纹模板与游戏客户端请求头/字段。`pcr_auth.py` 中的 `MODOL_RSA`、`MODOL_LOGIN`、`MODOL_CAPTCHA` 三个模板来自该项目的公开素材（按 pcr-login-tools 的说明为 CC BY-NC-SA 4.0）；这部分仅限非商业用途并保留署名。
- [SonderXiaoming/kanna_connection_redive_2](https://github.com/SonderXiaoming/kanna_connection_redive_2)：游戏会话、个人资料字段与机器人绑定流程的验证参考。

本插件不是上述项目、Bilibili 或《公主连结》官方的官方产品，也没有得到它们的背书。

使用账号密码换取 `access_key` 并自动查询游戏数据属于非官方用法，可能违反相关服务条款并带来账号被风控/限制的风险。插件只在你自己的电脑上、由你本人主动发起绑定，不保存 B 站密码，不提供查询他人账号的功能；是否使用及后果由使用者自行评估。

除上述三个设备指纹模板受 CC BY-NC-SA 4.0 约束外，本插件自身代码按 MIT 许可提供。

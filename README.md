# 咖啡余量 (caffeine-miniapp)

无需登录、纯本机存储、支持离线查询与记录的**咖啡因摄入记录与代谢趋势预测工具**（同时提供 **微信小程序端** 与 **Android 独立离线安装包 APK**，100% 共享核心引擎与咖啡库）。

- **界面配色**：奶油白背景（`#FAF6F0`）、深咖色文字（`#2C1A12`）、琥珀色代谢曲线（`#D97706`），采用等宽数字突出时间与毫克数。
- **内置全场景咖啡与茶饮库 + 免重装 OTA 热更新**：覆盖中国大陆 **31 个主流品牌/集合**（12 大连锁咖啡、6 大精品与便利店现磨、7 大热门现制茶饮如霸王茶姬/喜茶/奈雪/古茗等、6 大包装即饮/冻干胶囊/手冲自制），当前核实录入 **268 款饮品、632 个规格**；支持 **月度 SOE 产区检索自动路由**、**客户端静态 JSON 免重装热更新（OTA）** 以及 **当日首发新品「配方速算积木」**。
- **严谨工程边界**：纯函数代谢引擎、按月分块（`cm_records_YYYY-MM`）带写失败回滚的本地存储、带版本号与按 ID 去重的 JSON 备份预览恢复。

---

## 一、 快速导入微信开发者工具（游客模式免 AppID）

当前工程已配置 `appid: "touristappid"`，在尚未准备正式微信小程序账号时可直接导入调试：

1. 打开桌面端 **微信开发者工具**（Windows / macOS，建议基础库 `>= 3.0.0`，工程默认配置 `3.3.5`）。
2. 点击 **「小程序」→「导入项目」**。
3. **目录** 选择本项目根目录（含 `project.config.json` 的目录，切勿只选 `miniprogram` 子目录）。
4. **AppID** 选择 **「测试号」或「游客模式（不使用云服务）」**，点击导入即可编译运行。
5. 研究源数据（`data-source/`）、校验与采集脚本（`scripts/`）、单元测试（`tests/`）、报告（`reports/`）已在 `project.config.json` 的 `packOptions.ignore` 中配置自动排除，不会打入小程序代码包（运行包总大小约 `300 KB`，远低于微信 `2 MB` 上限）。

---

## 二、 常用命令（Node.js >= 18）

本项目零外部 npm 重依赖，克隆或打开后可直接运行全部脚本：

```bash
# 1. 运行全量单元测试、数据库质量门禁测试、异常回滚与端到端闭环测试
npm test

# 2. 强校验咖啡因源数据库（地区、唯一ID、单位换算、浓缩估算、低因非零、复合咖啡因来源）
npm run data:validate

# 3. 从 data-source/curated/ 同时编译内置模块 miniprogram/data/coffee-catalog.js 与静态热更包 dist/ota/
npm run data:build

# 4. 一键秒录单款门店新品（自动识别浓缩/茶咖/摩卡/轻乳茶配方、通过门禁校验并重编全套产物）
npm run data:add -- --brand luckin --name "轻轻茉莉拿铁"
npm run data:add -- --brand luckin --name "秋日桂花乌龙拿铁" --dry-run

# 5. 执行全自动多品牌公开菜单巡检、高置信推断入库与 120 天超期季节款归档
npm run data:sync -- --apply

# 6. 生成 31 品牌完整性与覆盖率报告（输出至 reports/completeness-report.{md,json}）
npm run data:report

# 7. 执行公开页面采集/人工导入与差异对比（仅进入 staging 候选区并输出 reports/diff-*，不直接覆盖发布源）
npm run data:refresh
node scripts/data-refresh.js --dry-run
node scripts/data-refresh.js --import data-source/imports/sample-import.csv

# 8. 启动本地高保真浏览器预览台（默认 http://127.0.0.1:4173，自带 /ota/manifest.json 本地热更服务端点）
npm run preview

# 9. 同步核心模块与咖啡库至 Android 工程并一键打包签名 APK（输出至 dist/ 目录）
npm run android:sync
npm run android:build
```

---

## 三、 四大页面与核心规则说明

| 页面 | 核心能力 |
| :--- | :--- |
| **今日** | 展示当前预计剩余量（标明非血液浓度/实测值）、今日累计摄入量、跨午夜前日残留、可选睡觉时刻预计剩余量、支持 `30h（至次日06:00）/ 48h` 切换与触摸准星查询的 Canvas 2D 曲线（过去实线、未来虚线、有依据时显示不确定区间带）、常喝/收藏快速记录。前台每 60 秒自动刷新，切回前台按实际时间重算。 |
| **记录** | 按日切换浏览、补记历史任意时间、编辑份数与分杯比例（如只喝半杯 `50%`）、删除记录、一键「再次记录同款」。无可靠含量的记录允许保存并显式标记为「未计入估算」，绝不按 `0 mg` 混淆。历史记录保存饮品规格快照，后续更新内置咖啡库不会篡改既有记录。 |
| **咖啡库** | 四大场景分组、31 品牌筛选、12 细分品类芯片、菜单核实说明展示、中英文名/常见别名/拼音首字母（如 `生椰`、`伯牙绝弦`、`byjx`、`Flat White`、`低因`）搜索、杯型/冷热/茶底豆种切换、来源摘要与换算/配方依据查看、一键复制来源链接、收藏规格。 |
| **我的** | 半衰期假设调整（默认 `5.0h`，支持 `2.0–10.0h`）、可选睡觉时间参考线、带版本号 JSON 备份导出、导入校验预览（自动按记录 ID 去重，损坏备份零污染拦截）、合并或覆盖恢复、清空记录、计算公式与 [EFSA 咖啡因资料](https://www.efsa.europa.eu/sites/default/files/corporate_publications/files/efsaexplainscaffeine150527.pdf) 说明。 |

---

## 四、 目录结构

```text
.
├── miniprogram/                 # 原生微信小程序运行包代码
│   ├── app.js / app.json / app.wxss / sitemap.json
│   ├── assets/tabs/             # TabBar 图标资源
│   ├── core/                    # 纯函数核心模块（无 UI 耦合）
│   │   ├── time.js              # 时区感知日期时间工具
│   │   ├── metabolism.js        # 一阶消除叠加模型与曲线构建
│   │   ├── catalog.js           # 目录检索、规格匹配与不可变快照生成
│   │   ├── storage.js           # 按月分块本地存储、版本迁移与写失败原子回滚
│   │   ├── backup.js            # 版本化 JSON 备份导出、预览、ID 去重与恢复
│   │   └── chart-renderer.js    # 跨端共享的原生 Canvas 2D 曲线绘制器
│   ├── data/
│   │   └── coffee-catalog.js    # 编译生成的只读精简咖啡库
│   ├── components/
│   │   ├── metabolism-chart/    # Canvas 2D 交互曲线自定义组件
│   │   └── intake-editor/       # 记录新增/补记/编辑/自定义饮品抽屉组件
│   └── pages/                   # 今日(today)、记录(records)、咖啡库(catalog)、我的(mine)
├── data-source/                 # 离线数据工程源（打包自动忽略）
│   ├── schema.js                # 数据模型与确定性配方计算器
│   ├── references/              # 来源注册表与权威原料咖啡因参考基准
│   ├── curated/brands/          # 31 个品牌或集合的核实菜单与规格 JSON
│   ├── imports/                 # 人工整理 CSV/JSON 导入模板样例
│   └── staging/                 # 采集候选暂存区
├── scripts/                     # 数据校验、编译、完整性报告、采集刷新与本地预览服务
├── tests/                       # 单元、数据库质量、存储异常回滚与端到端闭环测试
├── reports/                     # 自动生成的 31 品牌完整性报告与采集差异报告
├── preview/                     # 本地浏览器预览台外壳（直接挂载 miniprogram/core 真模块）
├── android/                     # 原生 Android 离线客户端工程（filesDir 原子存储 + 系统文件选择器备份）
├── dist/                        # 编译输出的已签名 Android APK 安装包
└── docs/                        # 数据方法论、Android 使用指南与小程序真机验收清单
```

详细数据采集与估算规则请参阅 [docs/DATA_METHODOLOGY.md](docs/DATA_METHODOLOGY.md)，Android 安装包使用与文件备份说明请参阅 [docs/ANDROID_APP_GUIDE.md](docs/ANDROID_APP_GUIDE.md)，微信开发者工具及真机上线前检查项请参阅 [docs/WECHAT_DEVTOOLS_CHECKLIST.md](docs/WECHAT_DEVTOOLS_CHECKLIST.md)。

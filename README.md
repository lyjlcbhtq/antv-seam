# 经线两侧 · SEAM 180°

[打开在线地图](https://lyjlcbhtq.github.io/antv-seam/) · [查看截断对照](https://lyjlcbhtq.github.io/antv-seam/#id=us2000h9e2&r=300&cut=1) · [空间分析代码](docs/nearby.mjs) · [实测数字](tests/result.json)

**同一个 300 km 搜索圆，为什么会查到 25 个或 128 个震中？**

2018 年 9 月 6 日，斐济附近一个 M7.9 事件的震中在东经 179.3502°。18 天前发生的 M8.2 事件在西经 178.1530°。两者经度的直接差超过 357°，沿球面距离却只有 **266.65 km**。在反经线处把候选框一刀切断，就会漏掉后者。

![经线两侧主界面。青色圆点同侧，橙色菱形跨线，白色圆环是当前圆心。](tests/map.jpg)

这是一个可直接运行的 AntV L7 3.0 使用案例。浏览器在本地处理 1,722 条历史地震记录，无需密钥、地图瓦片或后端。没有实时地震信息，也不判断事件的成因或风险。

## 用一分钟核对

1. 打开地图，保持 M5.0 及以上、全部深度、2016–2025 年。以 M7.9 事件为圆心，排除该事件，圆内共 128 个震中，其中 103 个在另一侧。试试「在 180° 截断」，斜纹区就是遗漏范围。清单、统计与 GeoJSON 始终保留完整结果。
2. 点「2018」。圆内只剩 54 个，跨线 46 个。打开「圆内事件」，搜 `us1000gcii`，点这一行可以反向查询。
3. 重置后点「比较圆心」。1,022 个候选圆完全位于样本区内。按跨线数排序，选 [us7000j3xh](https://lyjlcbhtq.github.io/antv-seam/#id=us7000j3xh&r=300) 可核对圆内 164 个、跨线 126 个。取消勾选可查看部分超界的圆，样本区外缺数据，无法补算。
4. 导出 GeoJSON 查看原始经纬度和切分后的搜索范围。也可以保存带条件和署名的 PNG，或复制链接还原筛选、圆心和对照状态。平移与缩放不写入分享链接。

地图支持点击空白处自选圆心、拖动平移、双击放大、方向键平移、加减号缩放和 Home 复位。也可以完全用清单和键盘操作。颜色之外，点形、斜线、计数与文字共同区分两侧。

[截断对照截图](tests/cut.jpg) · [移动端长图](tests/phone.jpg) · [浏览器验收记录](tests/BROWSER.md)

## 把计算接到 L7

[讨论 #2962](https://github.com/antvis/L7/issues/2962) 提到了可独立运行的邻近汇总。这里在应用里实现了一个适配器。它用已发布的 `L7.tableFromGeoJSON` 读写真实 DataTable。示例不扩展 L7 原型，也不依赖提案中的接口。

```js
// 在 docs/ 下加载 vendor/l7.min.js，以下代码作为 ES module 执行。
import { summarizeNearby } from './nearby.mjs';

const sites = L7.tableFromGeoJSON({
  type: 'FeatureCollection',
  features: [
    {type:'Feature', id:'us2000h9e2', properties:{},
     geometry:{type:'Point', coordinates:[179.3502, -18.4743]}},
    {type:'Feature', id:'us1000gcii', properties:{},
     geometry:{type:'Point', coordinates:[-178.153, -18.1125]}}
  ]
});
const out = summarizeNearby(L7, {
  source:sites, around:sites, distance:300000, excludeSameId:true
});
console.log(out.summary.pairs);  // 2 个有向配对
console.log(out.table.arrow.getChild('properties').get(0).across);  // 1
```

输入必须是同类点几何的 DataTable，经纬度顺序为经度、纬度。距离单位为米，取值从 0 到半个地球大圆周。输出 `table` 依次保留每个圆心的 ID 与原始坐标，属性为 `count` 和 `across`。输出 `summary` 提供来源数、圆心数、有向配对数、跨线配对数与实际候选比较次数。若要排除自身，请显式传入稳定且唯一的 ID。相同坐标、不同 ID 的两条记录仍可互为邻居。

### 三套坐标各司其职

| 环节 | 采用的表示 | 原因 |
| --- | --- | --- |
| 单个圆与清单 | 原始经纬度，Haversine 大圆距离，靠近对跖点时以正弦和余弦求角度 | 归一化经度差。球体平均半径为 6,371.0088 km。包含边界，误差容限 0.01 mm。深度仅用于过滤。 |
| 批量比较 | 单位球三维坐标 | 半径对应弦长 `2 sin(r / 2R)`。以此为网格边长，加上数值余量。命中的点在每个坐标上最多隔一格，因此只访问周围 27 格。边界再次用大圆距离核对。 |
| L7 显示与导出 | 显示经度旋转 180°，导出用原始经度 | 同一次旋转用于海岸、经纬网、点和圆。导出将跨线圆环在 ±180° 裁成两个多边形，避免横穿整幅地图的边。 |

[批量算子](docs/nearby.mjs)不依赖 DOM，可用于全球点对。跨线标记把 +180° 与 −180° 统一归入 −180°，采用原始经度直接差大于 180° 的约定。极点与对跖点的经度分侧没有唯一地理解释。邻域距离仍按球面计算。所有点都挤在同一个网格时，批量计算可能退化到逐对枚举。

[圆形裁切和页面筛选](docs/geo.mjs)专门服务于本例的区域及半径。它以 360 条短边近似显示和导出圆。计数采用连续距离判定，具有测量精度要求的工作需要考虑椭球模型和数据本身的误差。

[绘图代码](docs/scene.mjs)使用 L7 3.0.0-alpha.2 独立相机与 7 个图层。经纬网和海岸固定，圆形范围、背景点、边界、同侧和跨线点随条件更新。标注在独立画布按 CSS 像素排布，PNG 使用 `exportImage()` 与标注合成。WebGL2 不可用时由 Canvas 绘制相同图层，输入仍由 L7 读取。左下角标出实际渲染路径。

## 本地运行和验收

检出仓库后，运行以下命令。预览只监听本机回环地址，打开 <http://127.0.0.1:45860/> 即可。生产部署直接发布 `docs/`。浏览器使用 fetch 读取本地文件，需要 HTTP 服务。

```sh
python tools/preview.py
```

在另一个终端运行 `node tests/run.mjs`。不需要安装 npm 包。测试在 Python 3.12 与 Node.js 24 上准备。另可打开 <http://127.0.0.1:45860/__render-test>，对默认渲染和强制 Canvas 分别做 9 次 PNG 像素及图层切换检查。直接查看 [Canvas 版本](https://lyjlcbhtq.github.io/antv-seam/?view=canvas)。

- 独立三维向量角距公式校验 94,710 对距离，逐项比较 55 组查询结果。
- 逐对核验 1,722 × 1,721 = 2,963,562 个有向配对。默认 300 km 查询走网格实际检查 891,878 个候选，得到 461,674 对邻居，含跨线 9,886 对。减少的候选数只描述本样本，不能直接换算为运行时间。
- 再用 221,550 个全球合成配对测试反经线附近、极区与不同半径。合成数据只出现在测试中。

## 数据与许可

- [Live Atlas 数据快照](https://github.com/liveatlasearth/earthquake-catalogs/tree/98227e05150991a393137ebbaa7c6dc27fa95190)汇编自 [USGS ComCat](https://doi.org/10.5066/F7MS3QZH)。[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。从 17,503 条记录截取 2016–2025 年、南纬 13–27°、东经 170° 至西经 170°、M5.0 及以上的 1,722 条，保留七个字段，按 UTC 排序。不同事件的震级类型可能不同。原始 ID 可查询 [M7.9](https://earthquake.usgs.gov/earthquakes/eventpage/us2000h9e2) 和 [M8.2](https://earthquake.usgs.gov/earthquakes/eventpage/us1000gcii)。
- [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/) 1:10m land 5.1.1，公有领域。截取区域的 134 条外海岸环并保留四位小数，作为简化背景。
- [AntV L7](https://github.com/antvis/L7/releases/tag/v3.0.0-alpha.2) 来自 npm 上的固定 alpha 包，保留[原 MIT 许可](docs/vendor/LICENSE-L7.md)。项目的原创代码按 [MIT](LICENSE) 许可。OpenAI Codex 为参赛者设计、实现并测试本例。
- 如需从原始档重建，先将 `CONTEST_DOWNLOADS` 指向一个已存在的空缓存目录，再依次运行 `python tools/catalogue.py` 和 `python tools/assets.py`。脚本验证 Git blob 标识、npm SRI 和 Natural Earth 压缩包 SHA-256。常规使用无需重新下载。

## English quick start

**Seam 180** is a browser-based AntV L7 case study of nearby counts across the antimeridian. Open the [demo](https://lyjlcbhtq.github.io/antv-seam/) and switch between a complete circle and a query cut at 180°. The default search misses 103 of 128 neighbours if the opposite side is discarded. Choose 比较圆心 to rank all fully covered circles by missed events. The standalone [point-table operator](docs/nearby.mjs) takes L7 tables and a distance in metres, then returns another L7 table and a summary. It runs in Node as well as the browser. Use `python tools/preview.py` to serve the bundled snapshot and `node tests/run.mjs` to reproduce the checks.

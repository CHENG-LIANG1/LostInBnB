# Lost in BnB / 枕水人家

一个伪装成 2005 年民宿官网的中文恐怖推理游戏。

玩家需要浏览旧网站、核对互相矛盾的公告与记录，并使用站内搜索追查一宗跨越二十年的失踪事件。游戏不提供线索清单或完成度提示。

## 本地运行

```bash
cd zhenshui
python3 -m http.server 8000
```

然后打开：

```text
http://127.0.0.1:8000/introduction.html
```

## 项目结构

- `zhenshui/`：可直接运行的静态网站。
- `gamedesign/story_bible.md`：人物、规则、时间线与结局。
- `gamedesign/page_graph.md`：调查节奏和页面入口词。
- `gamedesign/site_spec.md`：网站体验与验收规格。

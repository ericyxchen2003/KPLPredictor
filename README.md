# KPL 比赛预测台

在浏览器打开 [KPLPredictor](https://ericyxchen2003.github.io/KPLPredictor/)，选择对阵战队，再按比赛进度录入实际禁选。五个候选各自显示模拟这一手后蓝红双方的预测胜率，以及相对当前的百分点变化。点选英雄即可录入。切到下一局会保留已用英雄，也可以补录前局阵容和赛果。

本站采用 seriesNet 加历史禁选检索，对第一候选按手位和分差校准。胜率模型根据完整或部分阵容、战队实力和已知前局的超预期表现计算。页面在浏览器本地推理，系列赛记录保存在当前浏览器。

2026 年 KPL 春季赛、夏季赛及年总的赛前冻结回测共 27,100 手，首选命中率为 24.65%，前五命中率为 60.77%。完整 BP 胜方命中率为 55.42%（1,355 局），Brier 分数为 0.24648。首选与胜方命中率的增益区间均包含零。

赛事信息和英雄头像来自腾讯。历史逐手记录经筛选、阵营校正后用于训练与回测。[腾讯赛事数据平台](https://pvp.qq.com/matchdata/index.html) · [火凤凰 KPL BP 数据集](https://github.com/Fire-Phoenixs/kpl-bp-dataset) · [上游许可](https://creativecommons.org/licenses/by-nc/4.0/)

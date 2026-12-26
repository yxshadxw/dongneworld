# 동네월드

지도에서 원하는 곳을 찍으면 그 동네를 마인크래프트 월드로 만들어 주는 웹입니다. 만드는 일은 모두 보는 사람의 브라우저 안에서 합니다.

사이트: https://yxshadxw.github.io/dongneworld/

- 월드: 자바판 1.21.4 이상(zip), 베드락판 1.21.60 이상(.mcworld)
- 지도: © [OpenStreetMap](https://www.openstreetmap.org/copyright) 기여자, [Overture Maps](https://overturemaps.org/)
- 산과 숲, 논밭, 하천, 다리, 지하차도, 지하철역, 담장, 송전탑, 안내판처럼 지도에 적힌 것을 되도록 모두 블록으로 옮깁니다. 땅 덮개는 [ESA WorldCover](https://esa-worldcover.org/) 위성 자료(CC BY 4.0)입니다.
- 3D 화면에서 건물이나 길을 누르면 주소, 쓰임, 층수, 가게 같은 정보가 나옵니다. 받은 자바판 zip의 `정보.csv`에도 같은 내용이 있습니다.
- 새로 지은 아파트 단지나 학교는 지도에 터만 있고 건물 모양이 없을 때가 있습니다. 그런 곳은 터에 맞춰 어림한 건물로 채우고, 화면과 `CREDITS.txt`에 추정이라고 적습니다.
- 지도에 없는 건물과 층수는 국토교통부 [GIS건물통합정보](https://www.data.go.kr/data/15083092/fileData.do)(CC BY, 출처: 국토교통부)로 채웁니다. 시·도별로 미리 작은 조각으로 바꿔 `gov/`에 담아 두면 고른 곳에 필요한 조각만 받아 씁니다. 거기에도 없을 때만 어림합니다.
- 이름난 아파트 단지와 학교의 동 이름, 층수, 높이는 국토교통부 [건축물대장](https://www.data.go.kr/data/15044720/fileData.do)(이용허락범위 제한 없음)이 `reg/`에 담겨 있으면 그대로 씁니다. 단지는 이름과 대지면적으로, 동은 건축면적으로 잇습니다. 대장에는 자리와 모양이 없어, 지도에 모양이 없는 단지는 자리와 모양이 계속 추정입니다. 조각은 `tools/register.mjs`로 만듭니다. 지번마다 적힌 지붕 종류(기와, 슬레이트, 판넬, 슁글)도 작은 집의 지붕에 씌웁니다.
- 새 도시에는 이미 헐린 옛 마을의 기록이 그 자료에 남아 있기도 합니다. 새 단지의 터 안이나 지금 찻길 위에 있고 다른 지도에는 없는 기록은 헐린 것으로 보고 뺍니다.
- 차도의 모양과 폭, 보도, 횡단보도, 중앙분리대, 담장, 계단, 버스정류장, 지하주차장 입구, 하천은 국토지리정보원 [국가기본도](https://www.vworld.kr/dtmk/dtmk_ntads_s001.do)(CC BY, 출처: 국토지리정보원, 2026년 7월)가 `base/`에 담겨 있으면 그대로 따릅니다. 차로 수는 잰 폭에서 셉니다. 없는 곳은 길의 등급을 보고 폭을 어림합니다.
- 나무는 위성으로 1m 간격으로 잰 높이 자료 [CHMv2](https://registry.opendata.aws/dataforgood-fb-forests/)(CC BY 4.0, Meta·World Resources Institute, Source imagery © 2016 Vantor)를 따릅니다. 시가지는 나무를 하나씩, 숲은 32m 칸마다 키를 옮깁니다. 나무의 종류와 숲 안의 정확한 자리는 어림이고, 사진이 찍힌 뒤에 심거나 벤 나무는 다릅니다. 조각은 `tree/`에 있고 `tools/trees.py`로 만듭니다.
- 큰 건물의 지붕색과 흙이 드러난 땅은 유럽 코페르니쿠스의 센티널-2 위성 사진(2026년 10월 무렵 맑은 날, 한 점 10m)에서 색 이름만 뽑아 씁니다. 전국이 `sky/`에 담겨 있고 `tools/sky.py`로 만듭니다. 넓이 300㎡가 넘는 지붕은 가장 많은 색을, 90~300㎡는 색이 뚜렷할 때만 따르고, 더 작은 집은 어림입니다. (Contains modified Copernicus Sentinel data 2026)
- 가게는 소상공인시장진흥공단 [상가(상권)정보](https://www.data.go.kr/data/15083033/fileData.do), 가로수는 산림청 [가로수 현황](https://www.data.go.kr/data/15120900/fileData.do), 과속방지턱은 행정안전부 [과속방지턱정보](https://www.data.go.kr/data/15028195/standard.do), 정류장 이름은 국토교통부 [버스정류장 위치정보](https://www.data.go.kr/data/15067528/fileData.do), 학교 외벽은 교육부 [학교 건물 외벽 현황](https://www.data.go.kr/data/15039123/fileData.do)(모두 이용허락범위 제한 없음), 교량은 국토교통부 [전국교량표준데이터](https://www.data.go.kr/data/15081953/fileData.do)(공공누리 제1유형)가 `spot/`과 `reg/`에 담겨 있으면 씁니다. 조각은 `tools/spots.mjs`로 만듭니다. 간판을 달 벽이 모자라면 1층 가게부터 달고, 나머지는 건물을 눌렀을 때 나옵니다. 가로수의 키는 위성으로 잰 값이 곁에 없으면 줄기 지름에서 어림합니다.
- 땅 높이는 유럽 코페르니쿠스의 위성 지형 [GLO-30](https://registry.opendata.aws/copernicus-dem/)(2010~2014년 무렵에 잼, 약 30m 간격)에서 건물과 나무의 높이를 덜어 낸 것입니다. 전국이 `dem/`에 담겨 있고, 조각이 없는 곳은 예전처럼 [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/)를 씁니다. 그 뒤에 새로 깎거나 메운 땅은 옛 모양일 수 있습니다. This product was produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved. The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-30.
- 논과 밭, 비닐하우스, 소나무 숲은 센티널-2 위성 사진 2025~2026년 것에서 가립니다. 모내기 철(5~6월)에 물이 찬 배미는 논, 겨울에 비닐처럼 비치는 배미는 비닐하우스, 겨울에도 푸른 숲은 소나무 숲으로 봅니다. 사진 날에 물이 없던 논은 둘레를 보고 짐작하므로 틀린 곳이 있을 수 있습니다. 전국이 `season/`에 담겨 있고 `tools/season.py`로 만듭니다. Contains modified Copernicus Sentinel data 2025-2026.
- 어린이보호구역, 제한 속도가 있는 무인교통단속카메라, 공원의 놀이와 운동 시설, 전통시장, 주차장은 공공데이터포털의 전국표준데이터([어린이보호구역](https://www.data.go.kr/data/15012891/standard.do), [단속카메라](https://www.data.go.kr/data/15028200/standard.do), [도시공원](https://www.data.go.kr/data/15012890/standard.do), [전통시장](https://www.data.go.kr/data/15012894/standard.do), [주차장](https://www.data.go.kr/data/15012896/standard.do))가 `mark/`에 담겨 있으면 세웁니다. `node tools/spots.mjs --공공 "<CSV를 받은 폴더>"`로 만듭니다. 공원 시설이 공원 안 어디에 있는지와 시장 문이 어느 골목에 서는지는 어림입니다.
- 논밭의 구획, 다리와 고가의 높이, 지하철역의 깊이는 자료에 없어 어림입니다.
- 서울 밖은 Overture Maps 원본을 바로 읽습니다. 원본은 매달 새 판이 나오고 옛 판은 지워지므로 `index.json`과 `tiles/`, `map.json`을 새로 만들어 올려야 합니다.

## 건물 자료 넣기

V-World에서 받은 시·도 전체데이터(SHP) zip을 한 번만 바꿔 담으면 됩니다. Node 20 이상만 있으면 됩니다.

```
node tools/convert.mjs "<zip이 든 폴더>"
node tools/convert.mjs --check
node tools/convert.mjs --look "<폴더>"     # 어떤 자료인지 보기만 하기
```

새 건물과 길은 국가기본도 zip을 받은 폴더로 한 번에 담습니다. 건물은 새 모양에 GIS건물통합정보의 높이, 쓰임, 지은 해를 옮겨 적고, 새 자료에 없는 옛 기록은 헐린 것으로 보고 뺍니다.

```
node tools/basemap.mjs "<국가기본도 zip이 든 폴더>"
```

파일이 잘렸거나 다른 자료면 까닭을 말하고 멈추며, 이미 담긴 자료는 건드리지 않습니다.

## 내 PC에서 사이트 열기

이 폴더의 사이트를 PC에서 그대로 열고, 나온 임시 주소로 휴대폰 같은 곳에서 들어올 수 있습니다. Node 20 이상과 [cloudflared](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/downloads/)만 있으면 되고 계정은 필요 없습니다.

```
node tools/pc-serve.mjs on        # 켜기. 창을 닫으면 꺼지고, 켤 때마다 주소가 바뀝니다
node tools/pc-serve.mjs address   # 지금 주소 보기
node tools/pc-serve.mjs check     # 사이트 파일만 나가는지 보기
node tools/pc-serve.mjs off       # 다른 창에서 끄기
```

주소를 아는 사람은 누구나 열 수 있습니다. 사이트 파일 말고는 나가지 않습니다.

`where.json`의 `home`에 다른 서버 주소를 적으면 `gov/`와 `base/`의 조각을 거기서 먼저 받고, 안 되면 이 저장소의 것을 씁니다. 비어 있으면 늘 이 저장소의 것을 씁니다.

마인크래프트는 Mojang의 상표이며, 이 사이트는 Mojang이나 Microsoft와 관련이 없습니다.

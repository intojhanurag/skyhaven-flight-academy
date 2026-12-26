# Skyhaven surface textures

All nine sets are released under [CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/). Each set name links to its source at [Poly Haven](https://polyhaven.com/license) or [ambientCG](https://ambientcg.com/license). These copies have been resized and compressed for the simulator.

| Source set | Author | Licence | Colour (bytes) | Normal (bytes) | ARM (bytes) |
|---|---|---|---:|---:|---:|
| [clean_asphalt](https://polyhaven.com/a/clean_asphalt) | Dimitrios Savva | CC0 | [350,756](textures/clean_asphalt/diff.jpg) | [319,124](textures/clean_asphalt/nor_gl.jpg) | [52,125](textures/clean_asphalt/arm.jpg) |
| [aerial_asphalt_01](https://polyhaven.com/a/aerial_asphalt_01) | Rob Tuytel | CC0 | [532,939](textures/aerial_asphalt_01/diff.jpg) | — | — |
| [concrete_floor_worn_001](https://polyhaven.com/a/concrete_floor_worn_001) | Dimitrios Savva, Rico Cilliers | CC0 | [202,958](textures/concrete_floor_worn_001/diff.jpg) | [36,732](textures/concrete_floor_worn_001/nor_gl.jpg) | [60,745](textures/concrete_floor_worn_001/arm.jpg) |
| [leafy_grass](https://polyhaven.com/a/leafy_grass) | Charlotte Baglioni | CC0 | [143,664](textures/leafy_grass/diff.jpg) | — | — |
| [brown_mud_dry](https://polyhaven.com/a/brown_mud_dry) | Rob Tuytel | CC0 | [160,985](textures/brown_mud_dry/diff.jpg) | — | — |
| [dirt_aerial_02](https://polyhaven.com/a/dirt_aerial_02) | Rob Tuytel | CC0 | [90,926](textures/dirt_aerial_02/diff.jpg) | — | — |
| [aerial_grass_rock](https://polyhaven.com/a/aerial_grass_rock) | Rob Tuytel | CC0 | [116,029](textures/aerial_grass_rock/diff.jpg) | — | — |
| [corrugated_iron](https://polyhaven.com/a/corrugated_iron) | Jenelle van Heerden, Dimitrios Savva | CC0 | [89,933](textures/corrugated_iron/diff.jpg) | [61,747](textures/corrugated_iron/nor_gl.jpg) | [42,370](textures/corrugated_iron/arm.jpg) |
| [Grass004](https://ambientcg.com/view?id=Grass004) | Lennart Demes | CC0 | [643,409](textures/Grass004/diff.jpg) | [160,868](textures/Grass004/nor_gl.jpg) | — |

The 16 JPEGs total **3,065,310 bytes**. Each size links to the corresponding file in `textures/<set>/`. The sRGB colour maps use `diff.jpg`. OpenGL normals use `nor_gl.jpg`. The `arm.jpg` data maps store ambient occlusion, roughness and metallic in the red, green and blue channels. The renderer reads both normal and data maps as linear values.

## Route map

`chart.jpg` (map behind the Flights pages): our own render of the terrain of this game (`worldHeight`). No outside map data.

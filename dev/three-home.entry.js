/* Вход для сборки public/js/vendor/three-home.js: только те части three.js,
   которые нужны рельефу Главной (public/js/home-scene.js). Лежит вне public/,
   на сайт не попадает. В проекте нет сборщика, поэтому готовый файл хранится
   в репозитории, как и остальные вендоры. Пересобрать:

     mkdir /tmp/t && cd /tmp/t && npm i three@0.188.0 esbuild
     cp <репозиторий>/dev/three-home.entry.js .
     npx esbuild three-home.entry.js --bundle --minify --format=iife \
       --global-name=THREE_HOME --target=es2020 --outfile=three-home.js

   После пересборки поднять ?v= в #hlLazySrc (public/index.html). */
export {
    WebGLRenderer, Scene, PerspectiveCamera, Group, Mesh, Shape, ExtrudeGeometry,
    PlaneGeometry, BoxGeometry, MeshPhysicalMaterial, MeshBasicMaterial, CanvasTexture,
    SRGBColorSpace, NeutralToneMapping, PCFShadowMap, DirectionalLight, PointLight,
    PMREMGenerator, Color, Raycaster, Vector2, Vector3, Fog, Plane
} from 'three';

// The page passes its language and copy in <script type="application/json" id="page-data">.
export const PAGE=JSON.parse(document.getElementById('page-data').textContent);
export const lang=document.documentElement.lang;
export const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;

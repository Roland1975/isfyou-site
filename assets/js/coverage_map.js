/* config/static/js/coverage_map.js */
/* [BUILDER-SITE-02] Interactive OSM Positron coverage explorer with inverse Spotlight mask (strict ES5, offline-safe) */
(function () {
  'use strict';

  var ML_JS = 'https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.js';
  var ML_CSS = 'https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.css';
  var STYLE_URL = 'https://tiles.openfreemap.org/styles/positron';
  var WORLD_RING = [[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]];
  var EMPTY_FC = { type: 'FeatureCollection', features: [] };

  var explorer = document.querySelector('[data-coverage-explorer="true"]');
  var dataEl = document.getElementById('coverage-geojson-data');
  if (!explorer || !dataEl) {
    return;
  }

  var payload;
  try {
    payload = JSON.parse(dataEl.textContent || '{}');
  } catch (_e) {
    return;
  }

  var features = Array.isArray(payload.features) ? payload.features : [];
  var territories = Array.isArray(payload.territories) ? payload.territories : [];
  if (!territories.length) {
    return;
  }

  var rootPrefix = explorer.getAttribute('data-root-prefix') || '../';
  var fallbackNotice = explorer.getAttribute('data-fallback-notice') || '';
  var stageEl = explorer.querySelector('[data-cov-stage]');
  var statusEl = explorer.querySelector('[data-cov-status]');
  var resetBtn = explorer.querySelector('[data-cov-reset]');
  var canvasEl = explorer.querySelector('[data-cov-canvas]');
  var buttons = explorer.querySelectorAll('.coverage-item[data-territory-slug]');

  var badgeEl = explorer.querySelector('[data-cov-badge]');
  var titleEl = explorer.querySelector('[data-cov-title]');
  var summaryEl = explorer.querySelector('[data-cov-summary]');
  var res12El = explorer.querySelector('[data-cov-res12]');
  var res9El = explorer.querySelector('[data-cov-res9]');
  var res6El = explorer.querySelector('[data-cov-res6]');
  var zstdEl = explorer.querySelector('[data-cov-zstd]');
  var caveatEl = explorer.querySelector('[data-cov-caveat]');
  var sheetEl = explorer.querySelector('[data-cov-sheet]');
  var portalEl = explorer.querySelector('[data-cov-portal]');

  var territoryBySlug = {};
  var featureBySlug = {};
  var validFeatures = [];
  var i;

  for (i = 0; i < territories.length; i++) {
    territoryBySlug[territories[i].territory_slug] = territories[i];
  }
  for (i = 0; i < features.length; i++) {
    var feat = features[i];
    if (feat && feat.properties && feat.properties.territory_slug) {
      featureBySlug[feat.properties.territory_slug] = feat;
      if (feat.geometry && feat.geometry.type && feat.geometry.coordinates) {
        validFeatures.push(feat);
      }
    }
  }

  var activeSlug = territories[0].territory_slug;
  var mapObj = null;
  var mapReady = false;

  function setStatus(text) {
    if (statusEl) {
      statusEl.textContent = text;
    }
  }

  function showFallback() {
    if (stageEl) {
      stageEl.classList.remove('is-live-map');
    }
    if (fallbackNotice) {
      setStatus(fallbackNotice);
    }
  }

  function extendGeomBounds(bounds, geom) {
    if (!geom || !geom.type || !geom.coordinates) {
      return false;
    }
    var ok = false;
    var r, p, m, coord;
    if (geom.type === 'Polygon') {
      for (r = 0; r < geom.coordinates.length; r++) {
        for (p = 0; p < geom.coordinates[r].length; p++) {
          coord = geom.coordinates[r][p];
          if (coord && coord.length >= 2) {
            bounds.extend([coord[0], coord[1]]);
            ok = true;
          }
        }
      }
    } else if (geom.type === 'MultiPolygon') {
      for (m = 0; m < geom.coordinates.length; m++) {
        for (r = 0; r < geom.coordinates[m].length; r++) {
          for (p = 0; p < geom.coordinates[m][r].length; p++) {
            coord = geom.coordinates[m][r][p];
            if (coord && coord.length >= 2) {
              bounds.extend([coord[0], coord[1]]);
              ok = true;
            }
          }
        }
      }
    }
    return ok;
  }

  function buildSpotlightMask(geom) {
    if (!geom || !geom.type || !geom.coordinates) {
      return EMPTY_FC;
    }
    var rings = [WORLD_RING];
    var idx;
    if (geom.type === 'Polygon' && geom.coordinates.length && geom.coordinates[0].length >= 4) {
      rings.push(geom.coordinates[0]);
    } else if (geom.type === 'MultiPolygon') {
      for (idx = 0; idx < geom.coordinates.length; idx++) {
        if (geom.coordinates[idx].length && geom.coordinates[idx][0].length >= 4) {
          rings.push(geom.coordinates[idx][0]);
        }
      }
    }
    if (rings.length < 2) {
      return EMPTY_FC;
    }
    return {
      type: 'Feature',
      properties: {},
      geometry: { type: 'Polygon', coordinates: rings }
    };
  }

  function fitGeometry(geom, durationMs) {
    if (!mapObj || !mapReady || !window.maplibregl || !geom) {
      return;
    }
    var bounds = new window.maplibregl.LngLatBounds();
    if (extendGeomBounds(bounds, geom) && !bounds.isEmpty()) {
      mapObj.fitBounds(bounds, { padding: 38, maxZoom: 11.5, duration: durationMs });
    }
  }

  function fitAllTerritories(durationMs) {
    if (!mapObj || !mapReady || !window.maplibregl) {
      return;
    }
    var bounds = new window.maplibregl.LngLatBounds();
    var hasAny = false;
    for (var k = 0; k < validFeatures.length; k++) {
      if (extendGeomBounds(bounds, validFeatures[k].geometry)) {
        hasAny = true;
      }
    }
    if (hasAny && !bounds.isEmpty()) {
      mapObj.fitBounds(bounds, { padding: 36, maxZoom: 10.5, duration: durationMs });
    }
  }

  function syncMapSpotlight(slug, durationMs) {
    if (!mapObj || !mapReady) {
      return;
    }
    var feat = featureBySlug[slug];
    var maskSrc = mapObj.getSource('coverage-spotlight');
    var activeSrc = mapObj.getSource('coverage-active');
    if (feat && feat.geometry) {
      if (maskSrc) {
        maskSrc.setData(buildSpotlightMask(feat.geometry));
      }
      if (activeSrc) {
        activeSrc.setData({ type: 'FeatureCollection', features: [feat] });
      }
      fitGeometry(feat.geometry, durationMs);
    } else {
      if (maskSrc) {
        maskSrc.setData(EMPTY_FC);
      }
      if (activeSrc) {
        activeSrc.setData(EMPTY_FC);
      }
    }
  }

  function updatePanel(slug, animateMap) {
    var props = territoryBySlug[slug];
    if (!props) {
      return;
    }
    activeSlug = slug;

    for (var b = 0; b < buttons.length; b++) {
      var isMatch = buttons[b].getAttribute('data-territory-slug') === slug;
      buttons[b].classList.toggle('is-active', isMatch);
      buttons[b].setAttribute('aria-pressed', isMatch ? 'true' : 'false');
    }

    if (badgeEl) { badgeEl.textContent = props.badge || ''; }
    if (titleEl) { titleEl.textContent = props.title || ''; }
    if (summaryEl) { summaryEl.textContent = props.short_summary || ''; }
    if (res12El) { res12El.textContent = props.res12_display || String(props.res12_cells || 0); }
    if (res9El) { res9El.textContent = props.res9_display || String(props.res9_cells || 0); }
    if (res6El) { res6El.textContent = String(props.res6_tiles || 0); }
    if (zstdEl) { zstdEl.textContent = props.zstd_mb_display || String(props.total_zstd_mb || 0) + ' MB'; }
    if (caveatEl) { caveatEl.textContent = props.bounds_caveat_note || ''; }

    var sameLink = props.detail_href === props.portal_href;
    if (sheetEl) {
      sheetEl.setAttribute('href', rootPrefix + (props.detail_href || ''));
      sheetEl.hidden = sameLink;
    }
    if (portalEl) {
      portalEl.setAttribute('href', rootPrefix + (props.portal_href || ''));
      portalEl.classList.toggle('btn-primary', sameLink);
      portalEl.classList.toggle('btn-secondary', !sameLink);
    }

    if (animateMap) {
      syncMapSpotlight(slug, 450);
    }
  }

  for (i = 0; i < buttons.length; i++) {
    (function (btn) {
      btn.addEventListener('click', function () {
        var slug = btn.getAttribute('data-territory-slug');
        if (slug) {
          updatePanel(slug, true);
        }
      });
    })(buttons[i]);
  }

  if (resetBtn) {
    resetBtn.addEventListener('click', function () {
      if (mapObj && mapReady) {
        var maskSrc = mapObj.getSource('coverage-spotlight');
        var activeSrc = mapObj.getSource('coverage-active');
        if (maskSrc) {
          maskSrc.setData(EMPTY_FC);
        }
        if (activeSrc) {
          activeSrc.setData(EMPTY_FC);
        }
        fitAllTerritories(450);
      }
    });
  }

  updatePanel(activeSlug, false);

  function loadMapLibre(callback) {
    if (window.maplibregl) {
      callback(true);
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      callback(false);
      return;
    }
    var settled = false;
    var finish = function (ok) {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      callback(ok && !!window.maplibregl);
    };
    var timer = setTimeout(function () {
      finish(false);
    }, 3500);
    var cssLink = document.createElement('link');
    cssLink.rel = 'stylesheet';
    cssLink.href = ML_CSS;
    document.head.appendChild(cssLink);
    var scriptEl = document.createElement('script');
    scriptEl.src = ML_JS;
    scriptEl.async = true;
    scriptEl.onload = function () { finish(true); };
    scriptEl.onerror = function () { finish(false); };
    document.head.appendChild(scriptEl);
  }

  function initInteractiveMap(hasMapLibre) {
    if (!hasMapLibre || !canvasEl || !stageEl || !validFeatures.length) {
      showFallback();
      return;
    }
    try {
      stageEl.classList.add('is-live-map');
      mapObj = new window.maplibregl.Map({
        container: canvasEl,
        style: STYLE_URL,
        center: [4.6, 50.55],
        zoom: 6.5
      });
      mapObj.addControl(new window.maplibregl.NavigationControl({ showCompass: false }), 'top-right');

      mapObj.on('load', function () {
        mapReady = true;
        mapObj.addSource('coverage-territories', {
          type: 'geojson',
          data: { type: 'FeatureCollection', features: validFeatures }
        });
        mapObj.addLayer({
          id: 'coverage-fill',
          type: 'fill',
          source: 'coverage-territories',
          paint: {
            'fill-color': ['match', ['get', 'kind'], 'free_sample', '#0284C7', '#1E40AF'],
            'fill-opacity': 0.14
          }
        });
        mapObj.addLayer({
          id: 'coverage-outline',
          type: 'line',
          source: 'coverage-territories',
          paint: {
            'line-color': ['match', ['get', 'kind'], 'free_sample', '#0284C7', '#1E40AF'],
            'line-width': 1.8,
            'line-opacity': 0.72
          }
        });

        mapObj.addSource('coverage-spotlight', { type: 'geojson', data: EMPTY_FC });
        mapObj.addLayer({
          id: 'coverage-spotlight-mask',
          type: 'fill',
          source: 'coverage-spotlight',
          paint: { 'fill-color': '#0F172A', 'fill-opacity': 0.34 }
        });

        mapObj.addSource('coverage-active', { type: 'geojson', data: EMPTY_FC });
        mapObj.addLayer({
          id: 'coverage-active-outline',
          type: 'line',
          source: 'coverage-active',
          paint: {
            'line-color': ['match', ['get', 'kind'], 'free_sample', '#0284C7', '#1E40AF'],
            'line-width': 3.2,
            'line-opacity': 1
          }
        });

        mapObj.on('click', 'coverage-fill', function (ev) {
          if (!ev.features || !ev.features.length) {
            return;
          }
          var best = ev.features[0];
          var bestCells = Number((best.properties && best.properties.res12_cells) || 0);
          for (var f = 1; f < ev.features.length; f++) {
            var cand = ev.features[f];
            var candCells = Number((cand.properties && cand.properties.res12_cells) || 0);
            if (candCells > 0 && (bestCells === 0 || candCells < bestCells)) {
              best = cand;
              bestCells = candCells;
            }
          }
          if (best.properties && best.properties.territory_slug) {
            updatePanel(best.properties.territory_slug, true);
          }
        });

        mapObj.on('mouseenter', 'coverage-fill', function () {
          mapObj.getCanvas().style.cursor = 'pointer';
        });
        mapObj.on('mouseleave', 'coverage-fill', function () {
          mapObj.getCanvas().style.cursor = '';
        });

        setStatus('Interactive OSM Positron · OGC:CRS84');
        syncMapSpotlight(activeSlug, 0);
      });

      mapObj.on('error', function () {
        if (!mapReady) {
          showFallback();
        }
      });
    } catch (_err) {
      showFallback();
    }
  }

  loadMapLibre(initInteractiveMap);
})();

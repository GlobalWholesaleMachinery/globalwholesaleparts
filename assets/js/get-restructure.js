/* =============================================================================
   get-restructure.js
   Motor Grader -> Ground Engaging Tools corrected flow (Steps 3-8).
   Ported from the approved prototype:
   UMAIR_TESTING/MOCKUPS/ground-engaging-tools-real-page-with-corrected-flow.html
   -- rewritten to read data-driven content from window.GWP_GET_DATA (server-
   rendered from the get_attachments / get_wear_components tables) instead of
   the prototype's hardcoded arrays, and cleaned of the prototype's known
   double-init bug (single DOMContentLoaded listener only, see
   docs/get-restructure/03-prototype-spec.md intro note).

   Client decision 2026-08-27: the Rear/Multi-Shank Ripper branch is a FLAT
   grid of GET cards, same as every other attachment -- there is no separate
   shank->tip->pin dependency chain in this build.
   ============================================================================= */
(function () {
  'use strict';

  document.addEventListener('DOMContentLoaded', function () {
    var root = document.getElementById('gwp-get-restructure-root');
    if (!root || !window.GWP_GET_DATA) return; // graceful no-op if data/markup absent

    var CDN = root.getAttribute('data-cdn') || '';
    var DATA = window.GWP_GET_DATA; // array of attachments, each with .wear_components[]
    // Read from the DB (component.component), not hardcoded -- this same script already
    // works unmodified for any future machine type, since it takes the label from whichever
    // machine's PHP block rendered this root div (see the template's
    // gwp_render_get_restructure() for how a new machine type gets wired in).
    var MACHINE_LABEL = root.getAttribute('data-machine') || 'Machine';

    var attachSection = document.getElementById('gwp-attach-section');
    var getSection = document.getElementById('gwp-get-section');
    var specSection = document.getElementById('gwp-spec-section');
    var hwSection = document.getElementById('gwp-hw-section');
    var qtySection = document.getElementById('gwp-qty-section');
    var reviewSection = document.getElementById('gwp-review-section');

    // 2026-09-17: Ripper Shank/Shield/Tooth Hardware Segregation SOW (client-approved
    // against UMAIR_TESTING/MOCKUPS/2026-09-16-ripper-shank-shield-tooth-proposal.html).
    // Step 6 is no longer a single static 4-radio choice -- it now renders one
    // independently-addable card per get_hardware_groups row (Shank/Shield/Tooth
    // mounting hardware for Ripper), each resolved through fitment matching
    // (see resolveHardwareForGroup()) against the machine Make already selected
    // above this widget, plus the Model/Serial the customer enters in Step 5.

    // Machine Make is collected directly in Step 5 (state.spec.make) rather
    // than read from the page's own Machinery-Type/Manufacturer filter above
    // this widget -- that filter's actual markup was found to differ between
    // this codebase and what's currently live (old per-machine checkbox
    // scheme locally, no separate Manufacturer selector at all), so reading
    // it via a guessed selector would be fragile. Self-contained is safer.

    // Real fitment lookup against get_hardware_fitment_rules (see
    // db/get-restructure/010_shank_shield_tooth_hardware.sql). Rules are ordered
    // by priority DESC server-side; the first rule whose non-null fields all
    // match wins. shank_part_number rules are skipped today -- there is no
    // customer-facing "select your exact shank" field yet (no real shank
    // catalog exists to build one from), so a rule requiring it can never be
    // confirmed a match; it falls through to the next rule / the default kit.
    // Every rule table is empty until the client supplies real per-shank OEM
    // data (see Open Question 2/3) -- this always resolves to the default kit
    // today, which is the honest, correct behavior, not a bug.
    function resolveHardwareForGroup(group) {
      var make = state.machineMake;
      var model = state.spec.model;
      var serial = state.spec.serial;
      var rules = group.fitment_rules || [];
      for (var i = 0; i < rules.length; i++) {
        var r = rules[i];
        if (r.machine_make && (!make || r.machine_make.toLowerCase() !== make.toLowerCase())) continue;
        if (r.machine_model && (!model || model.toLowerCase().indexOf(r.machine_model.toLowerCase()) === -1)) continue;
        if (r.serial_prefix && (!serial || serial.toUpperCase().indexOf(r.serial_prefix.toUpperCase()) !== 0)) continue;
        if (r.shank_part_number) continue; // no real shank-selection field yet, can't confirm this match
        return { items: r.items, matched: true };
      }
      return { items: group.items || [], matched: false };
    }

    var state = { attachment: null, wearComponents: [], spec: {}, hardware: null, hardwareGroups: {}, machineMake: null };

    // ---- helpers ---------------------------------------------------------
    function el(tag, attrs, html) {
      var e = document.createElement(tag);
      if (attrs) {
        Object.keys(attrs).forEach(function (k) { e.setAttribute(k, attrs[k]); });
      }
      if (html !== undefined) e.innerHTML = html;
      return e;
    }

    function cardImage(item) {
      if (item.image_path && item.is_illustrative !== 'y') {
        return '<img src="' + CDN + 'assets/images/' + item.image_path + '" class="img-fluid mb-2">';
      }
      // Illustrative / missing photo -- honest placeholder, never substitute a
      // web-sourced or OEM photo (active trademark cease-and-desist, see
      // caterpillar-cease-and-desist project memory).
      return '<div class="get-photo-flag">ILLUSTRATIVE</div>' +
        '<div style="width:100%;height:70px;display:flex;align-items:center;justify-content:center;' +
        'background:#f4f7fa;border:1px dashed #c9d3dd;border-radius:4px;color:#8a97a5;font-size:11px;' +
        'margin-bottom:8px;">Photo pending</div>';
    }

    function titleBar(text, badgeText, badgeClass) {
      var h = el('div', { class: 'get-step-title' });
      h.appendChild(document.createTextNode(text));
      if (badgeText) {
        var b = el('span', { class: 'get-badge' + (badgeClass ? ' ' + badgeClass : '') }, badgeText);
        h.appendChild(b);
      }
      return h;
    }

    function resetFrom(fromKey) {
      var order = ['get', 'spec', 'hw', 'qty', 'review'];
      var idx = order.indexOf(fromKey);
      if (idx === -1) return;
      var sections = { get: getSection, spec: specSection, hw: hwSection, qty: qtySection, review: reviewSection };
      order.slice(idx).forEach(function (k) {
        var s = sections[k];
        if (s) s.innerHTML = '';
      });
      if (idx <= order.indexOf('hw')) { state.hardwareGroups = {}; state.hardware = null; }
    }

    // ---- Step 3: attachment cards -----------------------------------------
    function renderAttachments() {
      var wrap = el('div');
      wrap.appendChild(titleBar('Step 3 — Select the Attachment'));
      var grid = el('div', { class: 'get-card-grid' });
      DATA.forEach(function (att) {
        var col = el('div');
        var card = el('div', { class: 'btn btn-light custom-checkboxes custom-checkboxes-main w-100' });
        var input = el('input', {
          class: 'custom-checks', type: 'checkbox', style: 'width:14px;',
          id: 'gwp-att-' + att.slug, value: att.slug
        });
        var label = el('label', { class: 'custom-checks-label', for: 'gwp-att-' + att.slug },
          cardImage(att) + att.label);
        card.appendChild(input);
        card.appendChild(label);
        col.appendChild(card);
        grid.appendChild(col);

        input.addEventListener('change', function () {
          if (this.checked) {
            // enforce single-select: uncheck sibling attachment cards
            grid.querySelectorAll('input[type=checkbox]').forEach(function (other) {
              if (other !== input) other.checked = false;
            });
            state.attachment = att;
            resetFrom('get');
            renderGet(att);
          } else {
            state.attachment = null;
            resetFrom('get');
          }
        });
      });
      wrap.appendChild(grid);
      attachSection.innerHTML = '';
      attachSection.appendChild(wrap);
    }

    // ---- Step 4: GET / wear-component cards (flat grid, all attachments) -
    function renderGet(att) {
      var items = att.wear_components || [];
      var wrap = el('div');
      wrap.appendChild(titleBar('Step 4 — Select GET / Wear Component(s)', 'FILTERED BY ATTACHMENT'));
      if (!items.length) {
        wrap.appendChild(el('div', { class: 'get-callout get-callout-amber' },
          'No compatible parts are configured for this attachment yet — contact a Parts Manager for assistance.'));
        getSection.innerHTML = '';
        getSection.appendChild(wrap);
        return;
      }
      var grid = el('div', { class: 'get-card-grid' });
      state.wearComponents = [];
      items.forEach(function (item) {
        var col = el('div');
        var card = el('div', { class: 'btn btn-light custom-checkboxes custom-checkboxes-main w-100' });
        var input = el('input', {
          class: 'custom-checks', type: 'checkbox', style: 'width:14px;',
          id: 'gwp-get-' + item.slug, value: item.slug
        });
        var label = el('label', { class: 'custom-checks-label', for: 'gwp-get-' + item.slug },
          cardImage(item) + item.label);
        card.appendChild(input);
        card.appendChild(label);
        col.appendChild(card);
        grid.appendChild(col);

        input.addEventListener('change', function () {
          if (this.checked) {
            // Guard against double-add if a change event ever fires more than
            // once for the same checked state (defensive; not reproducible
            // via a real click, which only fires 'change' on an actual
            // checked-state transition).
            if (!state.wearComponents.some(function (w) { return w.slug === item.slug; })) {
              state.wearComponents.push(item);
            }
          } else {
            state.wearComponents = state.wearComponents.filter(function (w) { return w.slug !== item.slug; });
          }
          resetFrom('spec');
          if (state.wearComponents.length) renderSpec(att);
        });
      });
      wrap.appendChild(grid);
      getSection.innerHTML = '';
      getSection.appendChild(wrap);
    }

    // ---- Step 5: specification fields (universal field set) --------------
    function renderSpec(att) {
      var wrap = el('div');
      wrap.appendChild(titleBar('Step 5 — Specification / Part Detail'));
      var row = el('div', { class: 'get-field-row' });

      function field(key, labelText, placeholder) {
        var f = el('div', { class: 'get-field' });
        f.appendChild(el('label', {}, labelText));
        var input = el('input', { class: 'form-control get-input', type: 'text', placeholder: placeholder || '' });
        input.addEventListener('input', function () { state.spec[key] = input.value; });
        f.appendChild(input);
        row.appendChild(f);
        return input;
      }

      field('partType', 'Edge / Part Type', 'e.g. straight, serrated, curved');
      field('dimensions', 'Dimensions (L x W x T)', 'e.g. 72 x 6 x 5/8 in');
      field('mounting', 'Bolt Hole Pattern / Mounting', 'e.g. 10-hole, oval');
      wrap.appendChild(row);

      // Machine Make / Model / Serial-Prefix, split into their own fields (was
      // one combined free-text field before 2026-09-17) so real fitment
      // matching (see resolveHardwareForGroup) has something structured to
      // match against, per the client's SOW workflow (Machine Type → Make →
      // Model → Serial → Ripper → Shank).
      var row2 = el('div', { class: 'get-field-row' });
      field('make', 'Machine Make / Manufacturer (optional)', 'e.g. Caterpillar — helps verify fitment');
      field('model', 'Machine Model (optional)', 'e.g. 14M3 — helps verify fitment');
      field('serial', 'Serial Number / Prefix (optional)', 'e.g. RTY00500 — helps verify fitment');
      wrap.appendChild(row2);

      var btn = el('button', { type: 'button', class: 'primary-btn' }, 'Confirm Specification →');
      btn.style.marginTop = '4px';
      btn.addEventListener('click', function () {
        state.machineMake = state.spec.make || null;
        state.serialGiven = !!((state.spec.model && state.spec.model.trim()) || (state.spec.serial && state.spec.serial.trim()));
        resetFrom('hw');
        renderHardware(att);
      });
      wrap.appendChild(btn);

      specSection.innerHTML = '';
      specSection.appendChild(wrap);
    }

    var HW_OPTIONS = [
      'Complete Hardware Kit',
      'Individual Hardware',
      'No Hardware Required',
      'Reusing Existing'
    ];

    // ---- Step 6: installation hardware --------------------------------------
    // Dispatches on whether this attachment has real get_hardware_groups rows
    // (today: Ripper only, and only once db/get-restructure/
    // 010_shank_shield_tooth_hardware.sql has been run). Every other
    // attachment (Moldboard/Front Blade/Snow Wing/Snow Plow), and Ripper
    // itself before that migration runs, keeps the ORIGINAL static 4-radio
    // behavior unchanged -- this segregation is scoped to Ripper only per the
    // client's explicit 2026-09-17 decision, and must not regress every other
    // attachment's Step 6 while the migration hasn't been applied yet.
    function renderHardware(att) {
      var groups = att.hardware_groups || [];
      if (groups.length) {
        renderHardwareGroups(att, groups);
      } else {
        renderHardwareLegacy(att);
      }
    }

    function renderHardwareLegacy(att) {
      var wrap = el('div');
      wrap.appendChild(titleBar('Step 6 — Installation Hardware', 'MANDATORY'));
      var grid = el('div', { class: 'get-card-grid get-hw-grid' });
      HW_OPTIONS.forEach(function (opt, i) {
        var col = el('div');
        var card = el('div', { class: 'btn btn-light custom-checkboxes custom-checkboxes-main w-100 get-hw-option' });
        var input = el('input', { type: 'radio', name: 'gwp_hw', id: 'gwp-hw-' + i, value: opt });
        var label = el('label', { class: 'custom-checks-label', for: 'gwp-hw-' + i }, opt);
        card.appendChild(input);
        card.appendChild(label);
        col.appendChild(card);
        grid.appendChild(col);
        input.addEventListener('change', function () {
          state.hardware = opt;
          resetFromKeepHardware('qty');
          renderQty(att);
        });
      });
      wrap.appendChild(grid);
      hwSection.innerHTML = '';
      hwSection.appendChild(wrap);
    }

    // Segregated hardware groups (2026-09-17, Ripper Shank/Shield/Tooth
    // Hardware Segregation SOW, Ripper only). Each get_hardware_groups row
    // (Shank / Shield / Tooth mounting hardware) renders as its own
    // independently-addable card -- the customer can add any combination
    // (shank only, shield only, tooth only, or all 3), matching the client's
    // explicit "must not be combined into one generic category" rule.
    // Hardware shown per card is resolved through real fitment matching
    // (resolveHardwareForGroup) against Make/Model/Serial, falling back to the
    // group's default kit when no rule matches -- which is every case today,
    // since no real per-shank OEM data has been supplied yet (see README).
    function renderHardwareGroups(att, groups) {
      var wrap = el('div');
      wrap.appendChild(titleBar('Step 6 — Installation Hardware', 'ADD ANY COMBINATION'));

      var grid = el('div', { class: 'get-hw-groups' });
      groups.forEach(function (group) {
        var resolved = resolveHardwareForGroup(group);
        var col = el('div', { class: 'get-hw-panel' });

        var title = el('div', { class: 'get-hw-panel-title' });
        title.appendChild(document.createTextNode(group.label));
        if (resolved.matched) {
          title.appendChild(el('span', { class: 'get-badge get-badge-green' }, 'FITMENT MATCHED'));
        }
        col.appendChild(title);

        var body = el('div', { class: 'get-hw-panel-body' });
        if (group.is_illustrative === 'y' || !group.image_path) {
          body.appendChild(el('div', { class: 'get-hw-photo-slot' },
            'Photo pending — contact a Parts Manager for a reference image of this hardware.'));
        } else {
          body.appendChild(el('img', { src: CDN + 'assets/images/' + group.image_path, class: 'get-hw-photo' }));
        }

        var main = el('div', { class: 'get-hw-panel-main' });
        var chips = el('div', { class: 'get-hw-chips' });
        resolved.items.forEach(function (item) {
          var qtyText = item.qty_required > 1 ? ' (x' + item.qty_required + ')' : '';
          chips.appendChild(el('span', {}, item.label + qtyText));
        });
        if (!resolved.items.length) {
          chips.appendChild(el('span', { class: 'get-hw-chip-empty' }, 'No hardware pieces configured for this group yet'));
        }
        main.appendChild(chips);

        var qtyRow = el('div', { class: 'get-hw-qty-row' });
        qtyRow.appendChild(document.createTextNode('Qty (sets): '));
        var qtyInput = el('input', { type: 'text', class: 'get-hw-qty-input', value: '1', readonly: 'readonly' });
        var minusBtn = el('button', { type: 'button', class: 'get-hw-qty-btn' }, '−');
        var plusBtn = el('button', { type: 'button', class: 'get-hw-qty-btn' }, '+');
        minusBtn.addEventListener('click', function () {
          var v = Math.max(1, parseInt(qtyInput.value, 10) - 1);
          qtyInput.value = v;
          if (state.hardwareGroups[group.id]) { state.hardwareGroups[group.id].qty = v; }
        });
        plusBtn.addEventListener('click', function () {
          var v = parseInt(qtyInput.value, 10) + 1;
          qtyInput.value = v;
          if (state.hardwareGroups[group.id]) { state.hardwareGroups[group.id].qty = v; }
        });
        qtyRow.appendChild(minusBtn);
        qtyRow.appendChild(qtyInput);
        qtyRow.appendChild(plusBtn);
        main.appendChild(qtyRow);

        var addBtn = el('button', { type: 'button', class: 'primary-btn get-hw-add-btn' }, group.button_label || ('Add ' + group.label));
        addBtn.addEventListener('click', function () {
          state.hardwareGroups[group.id] = {
            group: group,
            qty: parseInt(qtyInput.value, 10) || 1,
            items: resolved.items,
            matched: resolved.matched
          };
          addBtn.textContent = '✓ Added — click again to update quantity';
          addBtn.classList.add('get-hw-added');
        });
        main.appendChild(addBtn);

        body.appendChild(main);
        col.appendChild(body);
        grid.appendChild(col);
      });
      wrap.appendChild(grid);

      var continueBtn = el('button', { type: 'button', class: 'primary-btn' }, 'Continue to Quantity & Compatibility →');
      continueBtn.style.marginTop = '14px';
      continueBtn.addEventListener('click', function () {
        resetFromKeepHardware('qty');
        renderQty(att);
      });
      wrap.appendChild(continueBtn);

      hwSection.innerHTML = '';
      hwSection.appendChild(wrap);
    }

    // Like resetFrom(), but does NOT clear state.hardwareGroups -- used when
    // continuing past Step 6 with hardware already added (resetFrom() alone
    // would wipe the very selections the customer just made).
    function resetFromKeepHardware(fromKey) {
      var savedGroups = state.hardwareGroups;
      var savedLegacy = state.hardware;
      resetFrom(fromKey);
      state.hardwareGroups = savedGroups;
      state.hardware = savedLegacy;
    }

    // ---- Step 7: fitment verification --------------------------------------
    // Quantity moved into each Step 6 hardware-group card (2026-09-17) since
    // hardware is now added per independent group, not as one global choice --
    // a single top-level qty field no longer means anything specific. This
    // step keeps the SOW-mandated "Fitment Requires Verification" compliance
    // text (AC-07) untouched.
    function renderQty(att) {
      var wrap = el('div');
      wrap.appendChild(titleBar('Step 7 — Confirm Compatibility'));
      var msg = state.serialGiven
        ? '⚠ Fitment Requires Verification — a Parts Manager will confirm exact compatibility against the machine details you provided before this order is finalized.'
        : '⚠ Fitment Requires Verification — no machine model/serial was provided; a Parts Manager will verify compatibility before this order is finalized.';
      wrap.appendChild(el('div', { class: 'get-verify' }, msg));

      var btn = el('button', { type: 'button', class: 'primary-btn' }, 'Confirm & Continue to Quote →');
      btn.style.marginTop = '10px';
      btn.addEventListener('click', function () {
        resetFromKeepHardware('review');
        renderReview(att);
      });
      wrap.appendChild(btn);

      qtySection.innerHTML = '';
      qtySection.appendChild(wrap);
    }

    // ---- Step 8: review + best-effort auto-fill of a nearby quote form ----
    function renderReview(att) {
      var wrap = el('div');
      wrap.appendChild(titleBar('Step 8 — Review', 'Feeds the Get a Quote form below'));

      var getLabel = state.wearComponents.map(function (w) { return w.label; }).join(', ');
      var specRows = [];
      if (state.machineMake) specRows.push(['Machine Make', state.machineMake]);
      if (state.spec.model) specRows.push(['Machine Model', state.spec.model]);
      if (state.spec.serial) specRows.push(['Serial Number / Prefix', state.spec.serial]);
      if (state.spec.partType) specRows.push(['Edge / Part Type', state.spec.partType]);
      if (state.spec.dimensions) specRows.push(['Dimensions (L x W x T)', state.spec.dimensions]);
      if (state.spec.mounting) specRows.push(['Bolt Hole Pattern / Mounting', state.spec.mounting]);

      var hwGroupList = Object.keys(state.hardwareGroups).map(function (k) { return state.hardwareGroups[k]; });
      var hwSummary;
      if (hwGroupList.length) {
        hwSummary = hwGroupList.map(function (hg) {
          var itemList = hg.items.map(function (it) { return it.label; }).join(', ') || 'no pieces configured';
          return hg.group.label + ' (x' + hg.qty + ' set' + (hg.qty > 1 ? 's' : '') + '): ' + itemList;
        }).join(' | ');
      } else {
        // Legacy path (non-Ripper attachments, or Ripper before
        // 010_shank_shield_tooth_hardware.sql has been run) -- single radio choice.
        hwSummary = state.hardware || 'None selected';
      }

      var table = el('table', { class: 'get-review-table' });
      [
        ['Machine', MACHINE_LABEL],
        ['Attachment', att.label],
        ['GET Component(s)', getLabel || '—']
      ].concat(specRows).concat([
        ['Installation Hardware', hwSummary]
      ]).forEach(function (pair) {
        var tr = el('tr');
        tr.appendChild(el('td', {}, pair[0]));
        tr.appendChild(el('td', {}, pair[1]));
        table.appendChild(tr);
      });
      wrap.appendChild(table);

      reviewSection.innerHTML = '';
      reviewSection.appendChild(wrap);

      // Auto-fill (FR-06): every Step 3-7 selection is written into the real quote
      // form's description field so nothing entered in this flow is lost when the
      // lead is emailed. Only one `parts_description` textarea is reachable on this
      // page (confirmed empirically -- the template's other 2 instances are gated
      // behind unrelated category branches and never render here), so a direct
      // selector is safe and correct, not the "shared multi-instance widget" risk
      // flagged earlier in the project -- see docs/get-restructure/06-implementation-plan.md §2.3.
      // Every line uses a consistent "Label: Value" format -- confirmed via a real
      // test email (2026-08-28) that the one line without a label ("Motor Grader —
      // Moldboard / Main Blade") read less clearly than the rest to someone actually
      // reading the sales inbox.
      var lines = [
        'Machine: ' + MACHINE_LABEL,
        'Attachment: ' + att.label,
        'GET Component(s): ' + (getLabel || 'n/a')
      ];
      specRows.forEach(function (row) { lines.push(row[0] + ': ' + row[1]); });
      lines.push('Installation Hardware: ' + hwSummary);
      var summary = lines.join('\n');
      var descField = document.querySelector('textarea[name="parts_description"]');
      if (descField) {
        descField.value = summary;
      }
    }

    renderAttachments();
  });
})();

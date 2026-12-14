    (function(){
      const R = new RegExp("__PATTERN__");
      const hrefOf = a => a.getAttribute('href') || '';
      // the same product can be linked twice in one card (image + name, with or without /ar, ?variant=…)
      const keyOf = h => h.replace(/^https?:\/\/[^/]+/, '').replace(/[?#].*$/, '').replace(/^\/(en|ar)(?=\/)/, '').replace(/\/$/, '');
      const links = [...document.querySelectorAll('a[href]')].filter(a => R.test(hrefOf(a)));
      const done = new Set(), items = [], cards = [];
      const skip = /(pts|off|%|sold out|out of stock|add|similar|options|wishlist|أضف|اضف|نفد|خصم|نقاط)/i;
      for (const a of links) {
        const href = hrefOf(a);
        if (done.has(keyOf(href))) continue;
        let box = a;
        while (box.parentElement) {
          const others = [...box.parentElement.querySelectorAll('a[href]')]
            .map(hrefOf).filter(h => R.test(h) && keyOf(h) !== keyOf(href));
          if (others.length) break;
          box = box.parentElement;
        }
        done.add(keyOf(href));
        // a cashback / points badge on the picture shows a number with a riyal sign («3»): it is not the price
        for (const img of box.querySelectorAll('img')) {
          if (!/cashback|loyalty|points|reward/i.test((img.getAttribute('src') || '') + (img.getAttribute('srcset') || ''))) continue;
          let badge = img;
          while (badge.parentElement && badge.parentElement !== box && badge.parentElement.innerText.trim().length <= 8) badge = badge.parentElement;
          badge.style.display = 'none';
        }
        cards.push({ href, box, lines: box.innerText
          .replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/٫/g, '.')
          .replace(/[\ue000-\uf8ff\u061c\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '')  // icon-font glyphs, direction marks
          .replace(/\u00a0/g, ' ')
          .replace(/[^\p{L}\p{M}\p{N}\p{P}\p{Zs}\n%+×]/gu, '')  // currency signs (incl. the new riyal sign U+20C1), icons
          .replace(/\d+\s*(pts|points|نقاط|نقطة)/gi, ' ')  // loyalty points sit beside the name on Danube
          .split('\n').map(s => s.trim()).filter(Boolean) });
      }
      // a text line found on most cards of the page (a department name, "Add", a badge) is never the product's name
      const freq = new Map();
      for (const c of cards) for (const l of new Set(c.lines)) freq.set(l, (freq.get(l) || 0) + 1);
      const common = l => cards.length >= 5 && freq.get(l) >= cards.length * 0.4 && !/\d/.test(l);
      for (const { href, box, lines: allLines } of cards) {
        const lines = allLines.filter(l => !common(l));
        let nums = lines.filter(l => /^\d{1,5}([.,]\d{1,2})?$/.test(l)).map(l => parseFloat(l.replace(',', '.'))).filter(n => n > 0);
        const lastLine = lines[lines.length - 1] || '';
        if (nums.length > 1 && /^\d+$/.test(lastLine)) nums.pop();   // quantity stepper
        // a lone "1" is the quantity box, not a price
        const numLines = lines.filter(l => /^\d{1,5}([.,]\d{1,2})?$/.test(l));
        if (numLines.includes('1')) nums = numLines.filter(l => l !== '1').map(l => parseFloat(l.replace(',', '.'))).filter(n => n > 0);
        if (!nums.length) continue;
        const named = lines.filter(l => /[A-Za-z\u0600-\u06FF]{2}/.test(l) && !skip.test(l) && !/\bSR\b|ر\.س/.test(l));
        if (!named.length) continue;
        let name = named.reduce((x, y) => y.length > x.length ? y : x);
        // the brand line sits just above the name (Tamimi); it can be on every card of a brand search
        const before = allLines[allLines.indexOf(name) - 1];
        if (before && before.length <= 22 && !/\d/.test(before) && /[A-Za-z\u0600-\u06FF]/.test(before)
            && !name.toLowerCase().includes(before.toLowerCase()) && !skip.test(before)) name = before + ' ' + name;
        let price = Math.min(...nums), top = Math.max(...nums);
        // a size picker on the card ("24 x 320مل" 67.00 / "320مل" 3.00): these are two products,
        // not a price and a crossed-out price. Keep the size the product's name speaks of.
        const sizeLine = l => /\d/.test(l) && /(مل|ml|لتر|\bl\b|جم|غرام|غم|\bg\b|كجم|كيلو|kg|حبة|حبه|pcs|×|\bx\b)/i.test(l) && l.length <= 20 && !/^\d+([.,]\d+)?$/.test(l);
        const variants = [];
        for (let i = 0; i + 1 < lines.length; i++)
          if (sizeLine(lines[i]) && /^\d{1,5}([.,]\d{1,2})?$/.test(lines[i + 1])) variants.push([lines[i], parseFloat(lines[i + 1].replace(',', '.'))]);
        if (variants.length >= 2) {
          const flat = s => s.toLowerCase().replace(/\s+/g, '').replace(/[×*]/g, 'x');
          const pick = variants.find(([s]) => flat(name).includes(flat(s))) || variants[0];
          price = pick[1]; top = pick[1];
        }
        const offer = lines.find(l => /(\d+\s*%|for\s+[\d.]+|\bOFF\b|خصم|بـ\s*[\d.]+)/i.test(l)) || null;
        const img = [...box.querySelectorAll('img')]
          .map(i => i.currentSrc || i.src || i.dataset.src || '')
          .concat([...box.querySelectorAll('[style*="background"]')]
            .map(e => ((e.getAttribute('style') || '').match(/url\(["']?([^"')]+)/) || [])[1] || ''))
          .find(s => /^https?:/.test(s) && !/\.svg(\?|$)|icon|logo|riyal|sar\.|loyalty|placeholder|no[-_ ]?(image|picture|photo|img)|default[-_]?image|fallback|\/(plus|minus|add|cart|close|arrow|star|rating|badge)[-_.][^\/]*$/i.test(s));
        items.push({ name, price, oldPrice: top > price && (top - price) / top <= 0.7 ? top : null, offer, image: img || null,
                     outOfStock: /(sold out|out of stock|نفد|غير متوفر)/i.test(box.innerText), url: href });
      }
      const pages = [...document.querySelectorAll('a[href*="page="]')]
        .map(a => parseInt((hrefOf(a).match(/page=(\d+)/) || [])[1] || '1'));
      return JSON.stringify({ items, maxPage: Math.max(1, ...pages) });
    })()

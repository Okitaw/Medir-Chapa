const state = {
  lastResult: null,
  lastSvg: "",
  colors: ["#7dd3fc", "#86efac", "#fde68a", "#fca5a5", "#c4b5fd", "#fdba74", "#99f6e4", "#f0abfc"]
};

const els = {
  sheetWidth: document.getElementById("sheetWidth"),
  sheetHeight: document.getElementById("sheetHeight"),
  materialThickness: document.getElementById("materialThickness"),
  margin: document.getElementById("margin"),
  kerf: document.getElementById("kerf"),
  piecesBody: document.getElementById("piecesBody"),
  addPieceBtn: document.getElementById("addPieceBtn"),
  generateBtn: document.getElementById("generateBtn"),
  clearBtn: document.getElementById("clearBtn"),
  exampleBtn: document.getElementById("exampleBtn"),
  exportSvgBtn: document.getElementById("exportSvgBtn"),
  exportTxtBtn: document.getElementById("exportTxtBtn"),
  svgPreview: document.getElementById("svgPreview"),
  message: document.getElementById("message"),
  scaleInfo: document.getElementById("scaleInfo"),
  reportStamp: document.getElementById("reportStamp"),
  reportCards: document.getElementById("reportCards"),
  placedList: document.getElementById("placedList"),
  unplacedList: document.getElementById("unplacedList"),
  scrapsList: document.getElementById("scrapsList")
};

function formatMm(value) {
  return `${Number(value).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mm`;
}

function formatArea(value) {
  return `${Number(value / 1000000).toLocaleString("pt-BR", { maximumFractionDigits: 3 })} m²`;
}

function setMessage(text, type = "error") {
  els.message.textContent = text;
  els.message.classList.toggle("success", type === "success");
}

function addPieceRow(piece = {}) {
  const tr = document.createElement("tr");
  tr.innerHTML = `
    <td><input type="text" class="piece-name" value="${piece.name || ""}" placeholder="Peça"></td>
    <td><input type="number" class="piece-width" min="1" step="0.1" value="${piece.width || ""}"></td>
    <td><input type="number" class="piece-height" min="1" step="0.1" value="${piece.height || ""}"></td>
    <td><input type="number" class="piece-qty" min="1" step="1" value="${piece.qty || 1}"></td>
    <td><input type="checkbox" class="piece-rotate" ${piece.canRotate ? "checked" : ""}></td>
    <td><input type="checkbox" class="piece-lock" ${piece.lock ? "checked" : ""}></td>
    <td><button class="remove-piece" type="button" aria-label="Remover peça">x</button></td>
  `;
  tr.querySelector(".remove-piece").addEventListener("click", () => tr.remove());
  els.piecesBody.appendChild(tr);
}

function getPositiveNumber(input, label, allowZero = false, optional = false) {
  const raw = input.value.trim();
  if (optional && raw === "") return 0;
  const value = Number(raw);
  if (raw === "" || Number.isNaN(value)) {
    throw new Error(`Preencha o campo "${label}".`);
  }
  if (value < 0 || (!allowZero && value <= 0)) {
    throw new Error(`O campo "${label}" precisa ser maior que ${allowZero ? "ou igual a " : ""}zero.`);
  }
  return value;
}

function readInputs() {
  const sheet = {
    width: getPositiveNumber(els.sheetWidth, "largura da chapa"),
    height: getPositiveNumber(els.sheetHeight, "altura da chapa"),
    thickness: getPositiveNumber(els.materialThickness, "espessura", true, true),
    margin: getPositiveNumber(els.margin, "margem externa", true),
    kerf: getPositiveNumber(els.kerf, "kerf", true)
  };

  if (sheet.margin * 2 >= sheet.width || sheet.margin * 2 >= sheet.height) {
    throw new Error("A margem externa é maior que a área útil da chapa.");
  }

  const pieces = [...els.piecesBody.querySelectorAll("tr")].map((row, index) => {
    const name = row.querySelector(".piece-name").value.trim() || `Peça ${index + 1}`;
    const width = getPositiveNumber(row.querySelector(".piece-width"), `largura de ${name}`);
    const height = getPositiveNumber(row.querySelector(".piece-height"), `altura de ${name}`);
    const qty = Math.floor(getPositiveNumber(row.querySelector(".piece-qty"), `quantidade de ${name}`));
    const canRotate = row.querySelector(".piece-rotate").checked;
    const lock = row.querySelector(".piece-lock").checked;
    return { name, width, height, qty, canRotate, lock };
  });

  if (!pieces.length) {
    throw new Error("Adicione pelo menos uma peça.");
  }

  const usableWidth = sheet.width - sheet.margin * 2;
  const usableHeight = sheet.height - sheet.margin * 2;
  for (const piece of pieces) {
    const normalFits = piece.width <= usableWidth && piece.height <= usableHeight;
    const rotatedFits = piece.canRotate && !piece.lock && piece.height <= usableWidth && piece.width <= usableHeight;
    if (!normalFits && !rotatedFits) {
      throw new Error(`A peça "${piece.name}" é maior que a área útil da chapa.`);
    }
  }

  return { sheet, pieces };
}

function expandPieces(pieces) {
  const expanded = [];
  pieces.forEach((piece, groupIndex) => {
    for (let i = 1; i <= piece.qty; i += 1) {
      expanded.push({
        ...piece,
        id: `${groupIndex + 1}-${i}`,
        label: `${piece.name} ${i}`,
        groupIndex,
        area: piece.width * piece.height
      });
    }
  });
  return expanded.sort((a, b) => {
    const areaDelta = b.area - a.area;
    if (areaDelta !== 0) return areaDelta;
    return Math.max(b.width, b.height) - Math.max(a.width, a.height);
  });
}

function orientationOptions(piece) {
  const options = [{ width: piece.width, height: piece.height, rotated: false }];
  if (piece.canRotate && !piece.lock && piece.width !== piece.height) {
    options.push({ width: piece.height, height: piece.width, rotated: true });
  }
  return options;
}

function pruneFreeRects(rects) {
  return rects.filter((rect, index) => {
    if (rect.width <= 0.01 || rect.height <= 0.01) return false;
    return !rects.some((other, otherIndex) => {
      if (index === otherIndex) return false;
      return (
        rect.x >= other.x - 0.01 &&
        rect.y >= other.y - 0.01 &&
        rect.x + rect.width <= other.x + other.width + 0.01 &&
        rect.y + rect.height <= other.y + other.height + 0.01
      );
    });
  });
}

function splitFreeRect(freeRect, usedRect) {
  const rightWidth = freeRect.x + freeRect.width - (usedRect.x + usedRect.width);
  const bottomHeight = freeRect.y + freeRect.height - (usedRect.y + usedRect.height);
  const candidates = [];

  if (rightWidth > 0) {
    candidates.push({
      x: usedRect.x + usedRect.width,
      y: freeRect.y,
      width: rightWidth,
      height: usedRect.height
    });
  }

  if (bottomHeight > 0) {
    candidates.push({
      x: freeRect.x,
      y: usedRect.y + usedRect.height,
      width: freeRect.width,
      height: bottomHeight
    });
  }

  if (usedRect.x > freeRect.x) {
    candidates.push({
      x: freeRect.x,
      y: freeRect.y,
      width: usedRect.x - freeRect.x,
      height: freeRect.height
    });
  }

  if (usedRect.y > freeRect.y) {
    candidates.push({
      x: freeRect.x,
      y: freeRect.y,
      width: freeRect.width,
      height: usedRect.y - freeRect.y
    });
  }

  return candidates;
}

function findBestPlacement(piece, freeRects, kerf) {
  let best = null;

  for (const option of orientationOptions(piece)) {
    for (let i = 0; i < freeRects.length; i += 1) {
      const rect = freeRects[i];
      if (option.width > rect.width + 0.01 || option.height > rect.height + 0.01) {
        continue;
      }

      const spaceRight = rect.width - option.width;
      const spaceBottom = rect.height - option.height;
      const occupiedWidth = option.width + (spaceRight > kerf ? kerf : 0);
      const occupiedHeight = option.height + (spaceBottom > kerf ? kerf : 0);
      if (occupiedWidth <= rect.width + 0.01 && occupiedHeight <= rect.height + 0.01) {
        const leftoverArea = rect.width * rect.height - occupiedWidth * occupiedHeight;
        const shortSide = Math.min(rect.width - occupiedWidth, rect.height - occupiedHeight);
        const score = leftoverArea * 10 + shortSide;
        if (!best || score < best.score) {
          best = { rectIndex: i, rect, option, occupiedWidth, occupiedHeight, score };
        }
      }
    }
  }

  return best;
}

function optimize(sheet, pieces) {
  const usable = {
    x: sheet.margin,
    y: sheet.margin,
    width: sheet.width - sheet.margin * 2,
    height: sheet.height - sheet.margin * 2
  };
  const freeRects = [{ ...usable }];
  const placed = [];
  const unplaced = [];

  // Algoritmo simples de bin packing por retângulos livres:
  // 1. ordena as peças da maior área para a menor;
  // 2. testa cada orientação permitida em todos os retângulos livres;
  // 3. escolhe o encaixe que deixa a menor sobra local;
  // 4. divide o retângulo livre ocupado em sobras menores e remove sobras contidas.
  for (const piece of expandPieces(pieces)) {
    const placement = findBestPlacement(piece, freeRects, sheet.kerf);
    if (!placement) {
      unplaced.push(piece);
      continue;
    }

    const usedRect = {
      x: placement.rect.x,
      y: placement.rect.y,
      width: placement.occupiedWidth,
      height: placement.occupiedHeight
    };

    placed.push({
      ...piece,
      x: placement.rect.x,
      y: placement.rect.y,
      width: placement.option.width,
      height: placement.option.height,
      rotated: placement.option.rotated
    });

    const split = splitFreeRect(placement.rect, usedRect);
    freeRects.splice(placement.rectIndex, 1, ...split);
    const pruned = pruneFreeRects(freeRects);
    freeRects.length = 0;
    freeRects.push(...pruned);
  }

  const scraps = freeRects
    .filter((rect) => rect.width >= 50 && rect.height >= 50)
    .sort((a, b) => b.width * b.height - a.width * a.height);

  return { sheet, usable, placed, unplaced, scraps };
}

function colorForPiece(piece) {
  return state.colors[piece.groupIndex % state.colors.length];
}

function renderSvg(result) {
  const { sheet, usable, placed, scraps } = result;
  const fontSize = Math.max(22, Math.min(sheet.width, sheet.height) * 0.018);
  const piecesMarkup = placed.map((piece) => {
    const fill = colorForPiece(piece);
    const label = `${piece.name}${piece.rotated ? " (girada)" : ""}`;
    const measure = `${piece.width} x ${piece.height} mm`;
    return `
      <g>
        <rect x="${piece.x}" y="${piece.y}" width="${piece.width}" height="${piece.height}" fill="${fill}" stroke="#1d2733" stroke-width="2"></rect>
        <text x="${piece.x + piece.width / 2}" y="${piece.y + piece.height / 2 - fontSize * 0.18}" text-anchor="middle" font-size="${fontSize}" font-weight="700" fill="#102027">${escapeHtml(label)}</text>
        <text x="${piece.x + piece.width / 2}" y="${piece.y + piece.height / 2 + fontSize * 1.05}" text-anchor="middle" font-size="${fontSize * 0.72}" fill="#102027">${measure}</text>
      </g>
    `;
  }).join("");

  const scrapsMarkup = scraps.map((scrap, index) => `
    <g>
      <rect x="${scrap.x}" y="${scrap.y}" width="${scrap.width}" height="${scrap.height}" fill="url(#scrapPattern)" stroke="#8aa1b5" stroke-width="1.5" stroke-dasharray="12 10"></rect>
      <text x="${scrap.x + 10}" y="${scrap.y + Math.min(34, scrap.height / 2)}" font-size="${fontSize * 0.62}" fill="#52677a">Sobra ${index + 1}: ${Math.round(scrap.width)} x ${Math.round(scrap.height)} mm</text>
    </g>
  `).join("");

  return `
    <svg class="sheet-svg" xmlns="http://www.w3.org/2000/svg" width="${sheet.width}mm" height="${sheet.height}mm" viewBox="0 0 ${sheet.width} ${sheet.height}" role="img" aria-label="Plano de corte da chapa">
      <defs>
        <pattern id="scrapPattern" width="28" height="28" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="28" height="28" fill="#f2f6fa"></rect>
          <line x1="0" y1="0" x2="0" y2="28" stroke="#d3dde8" stroke-width="8"></line>
        </pattern>
      </defs>
      <rect x="0" y="0" width="${sheet.width}" height="${sheet.height}" fill="#ffffff" stroke="#1d2733" stroke-width="4"></rect>
      <rect x="${usable.x}" y="${usable.y}" width="${usable.width}" height="${usable.height}" fill="#fbfdff" stroke="#0f766e" stroke-width="2" stroke-dasharray="18 10"></rect>
      ${scrapsMarkup}
      ${piecesMarkup}
    </svg>
  `.trim();
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function renderReport(result) {
  const sheetArea = result.sheet.width * result.sheet.height;
  const usedArea = result.placed.reduce((sum, piece) => sum + piece.width * piece.height, 0);
  const wastedArea = sheetArea - usedArea;
  const usage = sheetArea ? (usedArea / sheetArea) * 100 : 0;

  const metrics = [
    ["Área da chapa", formatArea(sheetArea)],
    ["Área usada", formatArea(usedArea)],
    ["Área desperdiçada", formatArea(wastedArea)],
    ["Aproveitamento", `${usage.toFixed(2).replace(".", ",")}%`],
    ["Posicionadas", result.placed.length],
    ["Fora", result.unplaced.length]
  ];

  els.reportCards.innerHTML = metrics.map(([label, value]) => `
    <div class="metric"><span>${label}</span><strong>${value}</strong></div>
  `).join("");

  els.placedList.innerHTML = result.placed.length
    ? result.placed.map((piece) => `<li>${escapeHtml(piece.label)}: ${formatMm(piece.width)} x ${formatMm(piece.height)} em X ${formatMm(piece.x)}, Y ${formatMm(piece.y)}${piece.rotated ? " (girada)" : ""}</li>`).join("")
    : "<li>Nenhuma peça posicionada.</li>";

  els.unplacedList.innerHTML = result.unplaced.length
    ? result.unplaced.map((piece) => `<li>${escapeHtml(piece.label)}: ${formatMm(piece.width)} x ${formatMm(piece.height)}</li>`).join("")
    : "<li>Todas as peças couberam.</li>";

  els.scrapsList.innerHTML = result.scraps.length
    ? result.scraps.map((scrap, index) => `<li>Sobra ${index + 1}: ${formatMm(scrap.width)} x ${formatMm(scrap.height)} em X ${formatMm(scrap.x)}, Y ${formatMm(scrap.y)}</li>`).join("")
    : "<li>Sem sobras retangulares relevantes.</li>";

  els.reportStamp.textContent = new Date().toLocaleString("pt-BR");
  state.lastResult = { ...result, sheetArea, usedArea, wastedArea, usage };
}

function buildTxtReport(result) {
  const lines = [
    "Otimizador de Corte de Chapas",
    `Gerado em: ${new Date().toLocaleString("pt-BR")}`,
    "",
    "Chapa",
    `- Largura: ${formatMm(result.sheet.width)}`,
    `- Altura: ${formatMm(result.sheet.height)}`,
    `- Espessura: ${result.sheet.thickness ? formatMm(result.sheet.thickness) : "não informada"}`,
    `- Margem externa: ${formatMm(result.sheet.margin)}`,
    `- Kerf: ${formatMm(result.sheet.kerf)}`,
    "",
    "Resumo",
    `- Área total: ${formatArea(result.sheetArea)}`,
    `- Área usada: ${formatArea(result.usedArea)}`,
    `- Área desperdiçada: ${formatArea(result.wastedArea)}`,
    `- Aproveitamento: ${result.usage.toFixed(2).replace(".", ",")}%`,
    `- Peças posicionadas: ${result.placed.length}`,
    `- Peças fora: ${result.unplaced.length}`,
    "",
    "Peças posicionadas"
  ];

  result.placed.forEach((piece) => {
    lines.push(`- ${piece.label}: ${piece.width} x ${piece.height} mm em X ${piece.x}, Y ${piece.y}${piece.rotated ? " (girada)" : ""}`);
  });

  lines.push("", "Peças que não couberam");
  if (result.unplaced.length) {
    result.unplaced.forEach((piece) => lines.push(`- ${piece.label}: ${piece.width} x ${piece.height} mm`));
  } else {
    lines.push("- Todas as peças couberam.");
  }

  lines.push("", "Sobras retangulares aproveitáveis");
  if (result.scraps.length) {
    result.scraps.forEach((scrap, index) => lines.push(`- Sobra ${index + 1}: ${Math.round(scrap.width)} x ${Math.round(scrap.height)} mm em X ${Math.round(scrap.x)}, Y ${Math.round(scrap.y)}`));
  } else {
    lines.push("- Sem sobras retangulares relevantes.");
  }

  return lines.join("\n");
}

function runOptimization() {
  try {
    const { sheet, pieces } = readInputs();
    const result = optimize(sheet, pieces);
    const svg = renderSvg(result);
    state.lastSvg = svg;
    els.svgPreview.innerHTML = svg;
    els.scaleInfo.textContent = `${formatMm(sheet.width)} x ${formatMm(sheet.height)}`;
    renderReport(result);
    els.exportSvgBtn.disabled = false;
    els.exportTxtBtn.disabled = false;
    setMessage(`Corte gerado: ${result.placed.length} peça(s) posicionada(s), ${result.unplaced.length} fora.`, "success");
  } catch (error) {
    setMessage(error.message);
  }
}

function downloadFile(filename, content, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function clearAll() {
  [els.sheetWidth, els.sheetHeight, els.materialThickness, els.margin, els.kerf].forEach((input) => {
    input.value = "";
  });
  els.piecesBody.innerHTML = "";
  els.svgPreview.innerHTML = '<div class="empty-state">Preencha os dados ou carregue o exemplo inicial para gerar a distribuição.</div>';
  els.reportCards.innerHTML = "";
  els.placedList.innerHTML = "";
  els.unplacedList.innerHTML = "";
  els.scrapsList.innerHTML = "";
  els.reportStamp.textContent = "sem cálculo";
  els.scaleInfo.textContent = "Aguardando corte";
  els.exportSvgBtn.disabled = true;
  els.exportTxtBtn.disabled = true;
  state.lastResult = null;
  state.lastSvg = "";
  setMessage("");
}

function fillExample() {
  clearAll();
  els.sheetWidth.value = 2750;
  els.sheetHeight.value = 1850;
  els.margin.value = 10;
  els.kerf.value = 3;
  addPieceRow({ name: "Lateral", width: 700, height: 400, qty: 2, canRotate: true, lock: false });
  addPieceRow({ name: "Prateleira", width: 1000, height: 350, qty: 4, canRotate: true, lock: false });
  addPieceRow({ name: "Fundo", width: 1000, height: 700, qty: 1, canRotate: false, lock: true });
  runOptimization();
}

els.addPieceBtn.addEventListener("click", () => addPieceRow({ qty: 1, canRotate: true }));
els.generateBtn.addEventListener("click", runOptimization);
els.clearBtn.addEventListener("click", clearAll);
els.exampleBtn.addEventListener("click", fillExample);
els.exportSvgBtn.addEventListener("click", () => {
  if (state.lastSvg) downloadFile("plano-de-corte.svg", state.lastSvg, "image/svg+xml;charset=utf-8");
});
els.exportTxtBtn.addEventListener("click", () => {
  if (state.lastResult) downloadFile("relatorio-de-corte.txt", buildTxtReport(state.lastResult), "text/plain;charset=utf-8");
});

fillExample();

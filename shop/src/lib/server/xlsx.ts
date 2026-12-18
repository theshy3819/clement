// 아주 작은 엑셀(.xlsx) 읽기·쓰기. 외부 라이브러리 없이 글자·숫자 셀만 다룬다.
// .xlsx 는 XML 파일들을 zip 으로 묶은 것이다. 읽을 때는 zip 폭탄을 막으려고 풀린 크기를 제한한다.
import { deflateRawSync, inflateRawSync } from "node:zlib";
import { badRequest } from "./errors";

// ---------------------------------------------------------------- zip

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function zip(files: { name: string; data: Buffer }[]) {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, "utf8");
    const packed = deflateRawSync(f.data);
    const crc = crc32(f.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 이름
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(f.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(f.data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, name, packed);
    centrals.push(central, name);
    offset += local.length + name.length + packed.length;
  }
  const dir = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

const MAX_UNZIPPED = 50 * 1024 * 1024;

function unzip(buf: Buffer): Map<string, Buffer> {
  const bad = () => badRequest("엑셀(.xlsx) 파일을 읽지 못했습니다. 엑셀에서 '다른 이름으로 저장 → Excel 통합 문서(.xlsx)'로 저장해 주세요.");
  const tooBig = () => badRequest("엑셀 파일이 너무 큽니다.");
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw bad();
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out = new Map<string, Buffer>();
  let total = 0;
  for (let i = 0; i < count; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw bad();
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const usize = buf.readUInt32LE(p + 24);
    const nlen = buf.readUInt16LE(p + 28);
    const xlen = buf.readUInt16LE(p + 30);
    const clen = buf.readUInt16LE(p + 32);
    const lho = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nlen).toString("utf8");
    p += 46 + nlen + xlen + clen;
    // 필요한 XML 만 푼다
    if (!name.startsWith("xl/") || !(name.endsWith(".xml") || name.endsWith(".rels"))) continue;
    if (lho + 30 > buf.length || buf.readUInt32LE(lho) !== 0x04034b50) throw bad();
    const start = lho + 30 + buf.readUInt16LE(lho + 26) + buf.readUInt16LE(lho + 28);
    const raw = buf.subarray(start, start + csize);
    // 파일이 적어 둔 풀린 크기(usize)는 믿지 않는다 (0 으로 적어 두면 제한을 그냥 지나간다). 실제로 푼 크기를 세고,
    // 풀 때도 남은 한도까지만 풀게 해서 작은 파일이 메모리를 몇 GB 쓰게 만들지 못하게 한다
    if (total >= MAX_UNZIPPED || usize > MAX_UNZIPPED - total) throw tooBig();
    let data: Buffer;
    if (method === 0) data = Buffer.from(raw);
    else if (method === 8) {
      try {
        data = inflateRawSync(raw, { maxOutputLength: MAX_UNZIPPED - total });
      } catch (e) {
        throw (e as { code?: string }).code === "ERR_BUFFER_TOO_LARGE" ? tooBig() : bad();
      }
    } else throw bad();
    total += data.length;
    if (total > MAX_UNZIPPED) throw tooBig();
    out.set(name, data);
  }
  return out;
}

// ---------------------------------------------------------------- XML

const decode = (s: string) =>
  s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, e: string) =>
    e === "amp" ? "&" : e === "lt" ? "<" : e === "gt" ? ">" : e === "quot" ? '"' : e === "apos" ? "'" : String.fromCodePoint(e[1] === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)),
  );

const encode = (s: string) =>
  s
    // XML 에 넣을 수 없는 제어 문자 제거
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/** 태그 이름이 여기서 끝나는지 (<c 를 찾을 때 <col, <cols 같은 다른 태그를 거른다) */
const endsTagName = (ch: string | undefined) => ch === ">" || ch === "/" || ch === " " || ch === "\t" || ch === "\n" || ch === "\r";

/**
 * <tag …>…</tag> 또는 <tag …/> 를 앞에서부터 차례로 찾는다. attrs 는 태그 이름 뒤의 속성 글자, body 는 안쪽 글자 (<tag/> 는 null).
 * 정규식을 쓰지 않고 indexOf 로 한 번만 훑는다: 닫는 태그가 없는 깨진 XML 을 정규식(<row…>[\s\S]*?</row>)으로 찾으면
 * 태그마다 파일 끝까지 다시 훑어 크기의 제곱만큼 걸리고, 그동안 서버가 멈춘다.
 */
function* elements(xml: string, tag: string): Generator<{ attrs: string; body: string | null }> {
  const open = `<${tag}`;
  const close = `</${tag}>`;
  let p = 0;
  for (;;) {
    const s = xml.indexOf(open, p);
    if (s < 0) return;
    if (!endsTagName(xml[s + open.length])) {
      p = s + open.length;
      continue;
    }
    const gt = xml.indexOf(">", s);
    if (gt < 0) return;
    const attrs = xml.slice(s + open.length, gt);
    if (attrs.endsWith("/")) {
      yield { attrs: attrs.slice(0, -1), body: null };
      p = gt + 1;
      continue;
    }
    const e = xml.indexOf(close, gt + 1);
    if (e < 0) return; // 닫는 태그가 없다. 뒤에 있는 같은 태그도 닫힐 수 없으니 그만 찾는다
    yield { attrs, body: xml.slice(gt + 1, e) };
    p = e + close.length;
  }
}

/** <tag …>…</tag> 를 모두 뺀 글자 */
function without(xml: string, tag: string): string {
  const open = `<${tag}`;
  const close = `</${tag}>`;
  if (!xml.includes(open)) return xml;
  let out = "";
  let p = 0;
  for (;;) {
    const s = xml.indexOf(open, p);
    if (s < 0) break;
    if (!endsTagName(xml[s + open.length])) {
      out += xml.slice(p, s + open.length);
      p = s + open.length;
      continue;
    }
    const e = xml.indexOf(close, s);
    if (e < 0) break;
    out += xml.slice(p, s);
    p = e + close.length;
  }
  return out + xml.slice(p);
}

/** <t> 들을 이어 붙인 글자 (서식 있는 글자는 <r><t> 로 나뉘어 있다). 윗주(<rPh>)는 뺀다 */
const textOf = (xml: string) => [...elements(without(xml, "rPh"), "t")].map((t) => decode(t.body ?? "")).join("");

const attr = (tag: string, name: string) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];

const colIndex = (ref: string) => {
  const letters = ref.match(/^[A-Z]+/)?.[0] ?? "A";
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
};

const colName = (i: number) => {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};

export type Sheet = { name: string; rows: string[][] };

/** 모든 시트를 글자 표로 읽는다 (숫자도 글자로). 빈 줄은 빈 배열 */
export function readXlsx(buf: Buffer): Sheet[] {
  const files = unzip(buf);
  // .NET OpenXML SDK 등은 태그에 <x:row> 처럼 접두어를 붙인다. 태그 이름의 접두어만 떼고 읽는다
  const xmlOf = (path: string) => files.get(path)?.toString("utf8").replace(/<(\/?)[A-Za-z_][\w.-]*:(?=[A-Za-z_])/g, "<$1");
  const wb = xmlOf("xl/workbook.xml");
  if (!wb) throw badRequest("엑셀(.xlsx) 파일이 아닙니다.");
  const rels = xmlOf("xl/_rels/workbook.xml.rels") ?? "";
  const target = new Map([...elements(rels, "Relationship")].map((e) => [attr(e.attrs, "Id") ?? "", attr(e.attrs, "Target") ?? ""]));
  const shared = [...elements(xmlOf("xl/sharedStrings.xml") ?? "", "si")].map((e) => textOf(e.body ?? ""));

  return [...elements(wb, "sheet")].map((sheet) => {
    const name = decode(attr(sheet.attrs, "name") ?? "");
    let path = target.get(attr(sheet.attrs, "r:id") ?? "") ?? "";
    path = path.startsWith("/") ? path.slice(1) : `xl/${path}`;
    const xml = xmlOf(path) ?? "";
    const rows: string[][] = [];
    for (const r of elements(xml, "row")) {
      const rowNo = Number(attr(r.attrs, "r") ?? rows.length + 1) - 1;
      if (rowNo > 10_000) break;
      const cells: string[] = [];
      for (const c of elements(r.body ?? "", "c")) {
        const ref = attr(c.attrs, "r");
        const idx = ref ? colIndex(ref) : cells.length;
        if (idx > 200) continue;
        const type = attr(c.attrs, "t");
        const body = c.body ?? "";
        const first = elements(body, "v").next();
        const v = first.done ? undefined : (first.value.body ?? undefined);
        let value = "";
        if (type === "s") value = shared[Number(v)] ?? "";
        else if (type === "inlineStr") value = textOf(body);
        else if (type === "b") value = v === "1" ? "TRUE" : "FALSE";
        else if (v != null) value = decode(v);
        while (cells.length < idx) cells.push("");
        cells[idx] = value;
      }
      while (rows.length < rowNo) rows.push([]);
      rows[rowNo] = cells;
    }
    return { name, rows };
  });
}

// ---------------------------------------------------------------- 쓰기

export type WriteSheet = {
  name: string;
  rows: (string | number | null)[][];
  /** 열 너비 (글자 수) */
  widths?: number[];
  /** 첫 줄을 굵게 + 배경색, 스크롤해도 고정 */
  header?: boolean;
};

/** 스타일: 0 기본, 1 머리줄(굵게·연보라 배경), 2 줄바꿈 */
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="2"><font><sz val="11"/><name val="맑은 고딕"/></font><font><b/><sz val="11"/><name val="맑은 고딕"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFECE8FF"/></patternFill></fill></fills>
<borders count="1"><border/></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf></cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

function sheetXml(s: WriteSheet) {
  const cols = s.widths?.length ? `<cols>${s.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>` : "";
  const pane = s.header ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` : "";
  const rows = s.rows
    .map((row, r) => {
      const style = s.header && r === 0 ? ` s="1"` : "";
      const cells = row
        .map((v, c) => {
          if (v == null || v === "") return "";
          const ref = `${colName(c)}${r + 1}`;
          if (typeof v === "number") return `<c r="${ref}"${style}><v>${v}</v></c>`;
          const wrap = !style && v.includes("\n") ? ` s="2"` : style;
          return `<c r="${ref}" t="inlineStr"${wrap}><is><t xml:space="preserve">${encode(v)}</t></is></c>`;
        })
        .join("");
      return `<row r="${r + 1}">${cells}</row>`;
    })
    .join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${pane}${cols}<sheetData>${rows}</sheetData></worksheet>`;
}

export function writeXlsx(sheets: WriteSheet[]): Buffer {
  const f = (name: string, s: string) => ({ name, data: Buffer.from(s, "utf8") });
  return zip([
    f(
      "[Content_Types].xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets
        .map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
        .join("")}</Types>`,
    ),
    f(
      "_rels/.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    ),
    f(
      "xl/workbook.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets
        .map((s, i) => `<sheet name="${encode(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
        .join("")}</sheets></workbook>`,
    ),
    f(
      "xl/_rels/workbook.xml.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets
        .map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`)
        .join("")}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    ),
    f("xl/styles.xml", STYLES),
    ...sheets.map((s, i) => f(`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s))),
  ]);
}

import { useState, useMemo, useEffect } from "react";
import { createClient } from "@supabase/supabase-js";
import {
  Truck, Users, FileWarning, Gauge, Shield, LogOut, Plus, Trash2, Pencil,
  X, AlertTriangle, CheckCircle2, Clock, LayoutDashboard, ChevronRight, Printer, Wrench,
  Fuel, ScrollText, Building2, CircleDot
} from "lucide-react";

// ========== Conexión a Supabase ==========
const SUPABASE_URL = "https://qhukarovcyxhsugkeqau.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFodWthcm92Y3l4aHN1Z2tlcWF1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODE1NjAyOTUsImV4cCI6MjA5NzEzNjI5NX0.bTzuAi9747iHCG118JkZ_i5vR5nJkA6Bj7veQGhKjOY";
const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// Mapeo de campos: la app usa camelCase, la base usa snake_case.
// Solo se listan los campos que difieren; el resto pasa igual.
const FIELD_MAP = {
  camiones: {},
  conductores: { camionId: "camion_id" },
  viajes: {
    camionId: "camion_id", conductorId: "conductor_id", kmInicial: "km_inicial", kmFinal: "km_final",
    horaSalida: "hora_salida", fechaLlegada: "fecha_llegada", horaLlegada: "hora_llegada",
    controlDescarga: "control_descarga", cruceFrontera: "cruce_frontera",
  },
  reparaciones: { camionId: "camion_id", fechaEgreso: "fecha_egreso", proximaRevision: "proxima_revision" },
  combustible: { camionId: "camion_id", conductorId: "conductor_id", precioLitro: "precio_litro", tanqueLleno: "tanque_lleno" },
  multas: { camionId: "camion_id", conductorId: "conductor_id", vencimientoPago: "vencimiento_pago" },
  neumaticos: { camionId: "camion_id", fechaColocacion: "fecha_colocacion", kmColocacion: "km_colocacion" },
  rotaciones: { neumaticoId: "neumatico_id" },
  usuarios: {},
};

function toDB(table, obj) {
  const map = FIELD_MAP[table] || {};
  const out = {};
  for (const k in obj) {
    const dbKey = map[k] || k;
    let v = obj[k];
    if (v === "") v = null; // la base prefiere null a cadenas vacías en numéricos/fechas
    out[dbKey] = v;
  }
  return out;
}

function fromDB(table, row) {
  const map = FIELD_MAP[table] || {};
  const inv = {};
  for (const appKey in map) inv[map[appKey]] = appKey;
  const out = {};
  for (const k in row) {
    const appKey = inv[k] || k;
    out[appKey] = row[k] === null ? "" : row[k];
  }
  return out;
}

// Hook: replica un useState pero sincronizado con una tabla de Supabase.
// Mantiene la misma interfaz [data, setData] que esperan los componentes,
// incluyendo setData(prev => next). Detecta altas, bajas y ediciones y las
// envía a la base, sin bloquear la interfaz (actualización optimista).
function useSupabaseTable(table) {
  const [data, setData] = useState([]);

  // Carga inicial
  useEffect(() => {
    let activo = true;
    supabase.from(table).select("*").then(({ data: rows, error }) => {
      if (!activo) return;
      if (error) { console.error("Error cargando", table, error.message); return; }
      setData((rows || []).map((r) => fromDB(table, r)));
    });
    return () => { activo = false; };
  }, [table]);

  // setter que detecta el cambio y lo persiste
  const setSync = (updater) => {
    setData((prev) => {
      const next = typeof updater === "function" ? updater(prev) : updater;
      persistDiff(table, prev, next);
      return next;
    });
  };

  return [data, setSync];
}

// Compara estado anterior y nuevo, y aplica insert / update / delete en la base.
function persistDiff(table, prev, next) {
  const prevById = Object.fromEntries(prev.map((r) => [r.id, r]));
  const nextById = Object.fromEntries(next.map((r) => [r.id, r]));

  // Altas y ediciones (upsert)
  for (const row of next) {
    const before = prevById[row.id];
    if (!before) {
      supabase.from(table).insert(toDB(table, row)).then(({ error }) => {
        if (error) console.error("Error insertando en", table, error.message);
      });
    } else if (JSON.stringify(before) !== JSON.stringify(row)) {
      const { id, ...rest } = toDB(table, row);
      supabase.from(table).update(rest).eq("id", row.id).then(({ error }) => {
        if (error) console.error("Error actualizando", table, error.message);
      });
    }
  }
  // Bajas
  for (const row of prev) {
    if (!nextById[row.id]) {
      supabase.from(table).delete().eq("id", row.id).then(({ error }) => {
        if (error) console.error("Error eliminando de", table, error.message);
      });
    }
  }
}

// Hook para la configuración de la empresa (una sola fila en la tabla config).
function useEmpresaConfig() {
  const [empresa, setEmpresa] = useState({ razonSocial: "" });

  useEffect(() => {
    let activo = true;
    supabase.from("config").select("*").eq("id", "empresa").maybeSingle().then(({ data, error }) => {
      if (!activo) return;
      if (error) { console.error("Error cargando config:", error.message); return; }
      if (data) setEmpresa({ razonSocial: data.razon_social || "" });
    });
    return () => { activo = false; };
  }, []);

  const guardarEmpresa = async (nueva) => {
    setEmpresa(nueva); // optimista
    const { error } = await supabase
      .from("config")
      .upsert({ id: "empresa", razon_social: nueva.razonSocial });
    if (error) console.error("Error guardando config:", error.message);
    return !error;
  };

  return [empresa, guardarEmpresa];
}

// ---------- Helpers ----------
const todayISO = () => new Date().toISOString().slice(0, 10);

function daysUntil(dateStr) {
  if (!dateStr) return null;
  const today = new Date(todayISO());
  const target = new Date(dateStr);
  return Math.ceil((target - today) / (1000 * 60 * 60 * 24));
}

function statusFromDate(dateStr) {
  const d = daysUntil(dateStr);
  if (d === null) return "sin-dato";
  if (d < 0) return "vencido";
  if (d <= 30) return "proximo";
  return "vigente";
}

const STATUS_META = {
  vigente: { label: "Vigente", color: "#3FB950", bg: "rgba(63,185,80,0.12)" },
  proximo: { label: "Por vencer", color: "#F5A623", bg: "rgba(245,166,35,0.14)" },
  vencido: { label: "Vencido", color: "#E5484D", bg: "rgba(229,72,77,0.14)" },
  "sin-dato": { label: "Sin dato", color: "#6B7785", bg: "rgba(107,119,133,0.12)" },
};

function formatDate(dateStr) {
  if (!dateStr) return "—";
  const [y, m, d] = dateStr.split("-");
  return `${d}/${m}/${y}`;
}

const DIAS_SEMANA = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
function diaSemana(dateStr) {
  if (!dateStr) return "";
  const d = new Date(dateStr + "T00:00:00");
  return DIAS_SEMANA[d.getDay()];
}

function sumField(rows, field) {
  const total = rows.reduce((acc, r) => acc + (Number(r[field]) || 0), 0);
  return total > 0 ? total.toLocaleString("es-AR") : "";
}

// ---------- Seed data ----------
const SEED_CAMIONES = [
  { id: "c1", patente: "AB123CD", marca: "Scania", modelo: "R450", anio: 2019, estado: "Activo", vtv: "2026-07-10", matafuego: "2026-06-30" },
  { id: "c2", patente: "AC456EF", marca: "Volvo", modelo: "FH16", anio: 2021, estado: "Activo", vtv: "2026-08-20", matafuego: "2026-12-01" },
  { id: "c3", patente: "AD789GH", marca: "Mercedes-Benz", modelo: "Actros", anio: 2017, estado: "Taller", vtv: "2026-05-15", matafuego: "2026-06-18" },
];

const SEED_CONDUCTORES = [
  { id: "d1", nombre: "Roberto Sánchez", dni: "28.456.123", telefono: "11-4455-6677", carnet: "2026-09-12", camionId: "c1" },
  { id: "d2", nombre: "Marcela Pérez", dni: "30.112.890", telefono: "11-2233-4455", carnet: "2026-06-25", camionId: "c2" },
  { id: "d3", nombre: "Jorge Ibáñez", dni: "25.998.001", telefono: "11-8899-0011", carnet: "2026-05-30", camionId: "c3" },
];

const SEED_KM = [
  {
    id: "k1", fecha: "2026-06-10", camionId: "c1", conductorId: "d1", origen: "Buenos Aires", destino: "Rosario",
    kmInicial: 152300, kmFinal: 152650, carga: "Materiales de construcción",
    horaSalida: "06:00", fechaLlegada: "2026-06-10", horaLlegada: "11:30",
    controlDescarga: "", permanencia: "", cruceFrontera: "No",
    km120: "", km140: "", km100: 350,
  },
  {
    id: "k2", fecha: "2026-06-12", camionId: "c2", conductorId: "d2", origen: "Córdoba", destino: "Mendoza",
    kmInicial: 88210, kmFinal: 88850, carga: "Bebidas envasadas",
    horaSalida: "05:30", fechaLlegada: "2026-06-12", horaLlegada: "14:00",
    controlDescarga: "Conforme", permanencia: "", cruceFrontera: "No",
    km120: "", km140: "", km100: 640,
  },
  {
    id: "k3", fecha: "2026-06-13", camionId: "c1", conductorId: "d1", origen: "Rosario", destino: "Buenos Aires",
    kmInicial: 152650, kmFinal: 153000, carga: "Retorno sin carga",
    horaSalida: "07:00", fechaLlegada: "2026-06-13", horaLlegada: "12:15",
    controlDescarga: "", permanencia: "", cruceFrontera: "No",
    km120: "350", km140: "", km100: "",
  },
];

const SECTIONS = ["dashboard", "flota", "reparaciones", "neumaticos", "combustible", "multas", "conductores", "vencimientos", "km", "usuarios", "empresa"];

const SEED_USERS = [
  {
    id: "u1", usuario: "admin", clave: "admin123", nombre: "Administrador General", role: "admin",
    permisos: { dashboard: "editar", flota: "editar", reparaciones: "editar", combustible: "editar", multas: "editar", conductores: "editar", vencimientos: "editar", km: "editar", usuarios: "editar" },
  },
  {
    id: "u2", usuario: "despachante", clave: "1234", nombre: "Lucía Gómez (Despacho)", role: "custom",
    permisos: { dashboard: "ver", flota: "ver", reparaciones: "ver", combustible: "editar", multas: "editar", conductores: "ver", vencimientos: "ver", km: "editar", usuarios: "ninguno" },
  },
  {
    id: "u3", usuario: "taller", clave: "1234", nombre: "Walter Díaz (Taller)", role: "custom",
    permisos: { dashboard: "ver", flota: "editar", reparaciones: "editar", combustible: "ver", multas: "ninguno", conductores: "ninguno", vencimientos: "editar", km: "ninguno", usuarios: "ninguno" },
  },
];

const SECTION_LABELS = {
  dashboard: "Panel",
  flota: "Flota",
  reparaciones: "Reparaciones",
  neumaticos: "Neumáticos",
  combustible: "Combustible",
  multas: "Multas",
  conductores: "Conductores",
  vencimientos: "Vencimientos",
  km: "Viajes",
  usuarios: "Usuarios y permisos",
  empresa: "Datos de la empresa",
};

const NAV_ICONS = {
  dashboard: LayoutDashboard,
  flota: Truck,
  reparaciones: Wrench,
  neumaticos: CircleDot,
  combustible: Fuel,
  multas: ScrollText,
  conductores: Users,
  vencimientos: FileWarning,
  km: Gauge,
  usuarios: Shield,
  empresa: Building2,
};

const REPARACION_ESTADOS = ["Pendiente", "En proceso", "Finalizada"];
const REPARACION_ESTADO_META = {
  Pendiente: { color: "#F5A623", bg: "rgba(245,166,35,0.14)" },
  "En proceso": { color: "#58A6FF", bg: "rgba(88,166,255,0.14)" },
  Finalizada: { color: "#3FB950", bg: "rgba(63,185,80,0.12)" },
};

const SEED_REPARACIONES = [
  {
    id: "r1", camionId: "c3", fecha: "2026-06-08", descripcion: "Cambio de pastillas de freno y discos delanteros",
    taller: "Taller Mecánico Ibáñez", costo: 185000, km: 312400, proximaRevision: "2026-12-08", estado: "Finalizada",
  },
  {
    id: "r2", camionId: "c1", fecha: "2026-06-14", descripcion: "Pérdida de aceite en motor, revisión de juntas",
    taller: "Service Oficial Scania", costo: 95000, km: 153000, proximaRevision: "", estado: "En proceso",
  },
  {
    id: "r3", camionId: "c2", fecha: "2026-06-16", descripcion: "Cambio de neumáticos traseros (2 unidades)",
    taller: "Gomería del Sur", costo: 420000, km: 88850, proximaRevision: "2026-09-01", estado: "Pendiente",
  },
];

const SEED_COMBUSTIBLE = [
  { id: "f1", camionId: "c1", conductorId: "d1", fecha: "2026-06-10", litros: 320, precioLitro: 1180, km: 152650, estacion: "YPF Ruta 9", tanqueLleno: true },
  { id: "f2", camionId: "c2", conductorId: "d2", fecha: "2026-06-12", litros: 280, precioLitro: 1150, km: 88850, estacion: "Shell Córdoba", tanqueLleno: true },
  { id: "f3", camionId: "c1", conductorId: "d1", fecha: "2026-06-13", litros: 300, precioLitro: 1180, km: 153000, estacion: "YPF Rosario", tanqueLleno: true },
];

const MULTA_ESTADOS = ["Pendiente", "Pagada", "En descargo"];
const MULTA_ESTADO_META = {
  Pendiente: { color: "#E5484D", bg: "rgba(229,72,77,0.14)" },
  Pagada: { color: "#3FB950", bg: "rgba(63,185,80,0.12)" },
  "En descargo": { color: "#58A6FF", bg: "rgba(88,166,255,0.14)" },
};

const SEED_MULTAS = [
  { id: "m1", camionId: "c1", conductorId: "d1", fecha: "2026-05-28", infraccion: "Exceso de velocidad (Ruta 9, km 145)", monto: 95000, vencimientoPago: "2026-06-28", estado: "Pendiente", acta: "A-2026-04512" },
  { id: "m2", camionId: "c3", conductorId: "d3", fecha: "2026-05-15", infraccion: "Falta de luces reglamentarias", monto: 42000, vencimientoPago: "2026-06-15", estado: "Pagada", acta: "A-2026-03987" },
  { id: "m3", camionId: "c2", conductorId: "d2", fecha: "2026-06-02", infraccion: "Estacionamiento en zona prohibida", monto: 28000, vencimientoPago: "2026-07-02", estado: "En descargo", acta: "A-2026-05120" },
];

// Posiciones según el tipo de unidad
const POSICIONES_TRACTORA = [
  "Delantera izquierda",
  "Delantera derecha",
  "Trasera izq. externa",
  "Trasera izq. interna",
  "Trasera der. externa",
  "Trasera der. interna",
  "Auxilio",
];

// Semi con disposición 2+1: tres ejes con rueda doble (ext + int) por lado = 12 gomas
const POSICIONES_ARRASTRE = [
  "Eje 1 izq. externa",
  "Eje 1 izq. interna",
  "Eje 1 der. externa",
  "Eje 1 der. interna",
  "Eje 2 izq. externa",
  "Eje 2 izq. interna",
  "Eje 2 der. externa",
  "Eje 2 der. interna",
  "Eje direccional izq. externa",
  "Eje direccional izq. interna",
  "Eje direccional der. externa",
  "Eje direccional der. interna",
  "Auxilio",
];

// Devuelve las posiciones correctas según el tipo de la unidad (camión).
function posicionesPara(camion) {
  if (camion && camion.tipo === "Arrastre") return POSICIONES_ARRASTRE;
  return POSICIONES_TRACTORA;
}

// Lista combinada (para ordenar y para casos sin unidad conocida)
const NEUMATICO_POSICIONES = [...POSICIONES_TRACTORA, ...POSICIONES_ARRASTRE.filter((p) => p !== "Auxilio")];

const NEUMATICO_ESTADOS = ["Nueva", "Usada", "Recapada", "A recapar", "Descartada"];
const NEUMATICO_ESTADO_META = {
  Nueva: { color: "#3FB950", bg: "rgba(63,185,80,0.12)" },
  Usada: { color: "#58A6FF", bg: "rgba(88,166,255,0.14)" },
  Recapada: { color: "#F5A623", bg: "rgba(245,166,35,0.14)" },
  "A recapar": { color: "#F5A623", bg: "rgba(245,166,35,0.14)" },
  Descartada: { color: "#6B7785", bg: "rgba(107,119,133,0.14)" },
};

const SEED_NEUMATICOS = [
  { id: "n1", camionId: "c1", posicion: "Delantera izquierda", marca: "Bridgestone", medida: "295/80 R22.5", estado: "Nueva", fechaColocacion: "2026-03-10", kmColocacion: 145000 },
  { id: "n2", camionId: "c1", posicion: "Delantera derecha", marca: "Bridgestone", medida: "295/80 R22.5", estado: "Nueva", fechaColocacion: "2026-03-10", kmColocacion: 145000 },
  { id: "n3", camionId: "c1", posicion: "Trasera izq. externa", marca: "Firestone", medida: "295/80 R22.5", estado: "Recapada", fechaColocacion: "2026-01-15", kmColocacion: 120000 },
];

// Historial de rotaciones de neumáticos
const SEED_ROTACIONES = [
  { id: "rot1", neumaticoId: "n3", fecha: "2026-05-20", km: 148000, desde: "Trasera der. externa", hasta: "Trasera izq. externa", nota: "Rotación por desgaste parejo" },
];

// ---------- UI atoms ----------
function StatusPill({ status }) {
  const meta = STATUS_META[status];
  return (
    <span
      className="status-pill"
      style={{ color: meta.color, background: meta.bg, borderColor: meta.color }}
    >
      <span className="status-dot" style={{ background: meta.color }} />
      {meta.label}
    </span>
  );
}

function Field({ label, children }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
    </label>
  );
}

function Modal({ title, onClose, children }) {
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{title}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Cerrar"><X size={18} /></button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

function EmptyState({ icon: Icon, title, hint }) {
  return (
    <div className="empty-state">
      <Icon size={28} strokeWidth={1.5} />
      <p className="empty-title">{title}</p>
      <p className="empty-hint">{hint}</p>
    </div>
  );
}

// ---------- Login ----------
function Login({ users, onLogin }) {
  const [usuario, setUsuario] = useState("");
  const [clave, setClave] = useState("");
  const [error, setError] = useState("");

  const submit = (e) => {
    e.preventDefault();
    const found = users.find((u) => u.usuario === usuario && u.clave === clave);
    if (!found) {
      setError("Usuario o contraseña incorrectos.");
      return;
    }
    onLogin(found);
  };

  return (
    <div className="login-screen">
      <div className="login-card">
        <div className="login-brand">
          <div className="brand-mark">
            <Truck size={26} strokeWidth={2} />
          </div>
          <div>
            <p className="brand-eyebrow">Panel operativo</p>
            <h1 className="brand-title">Control de Flota</h1>
          </div>
        </div>
        <form onSubmit={submit} className="login-form">
          <Field label="Usuario">
            <input value={usuario} onChange={(e) => setUsuario(e.target.value)} placeholder="admin" autoFocus />
          </Field>
          <Field label="Contraseña">
            <input type="password" value={clave} onChange={(e) => setClave(e.target.value)} placeholder="••••••••" />
          </Field>
          {error && <p className="form-error">{error}</p>}
          <button type="submit" className="btn btn-primary btn-block">Ingresar</button>
        </form>
      </div>
    </div>
  );
}

// ---------- Dashboard ----------
function Dashboard({ camiones, conductores, km }) {
  const alerts = useMemo(() => {
    const items = [];
    camiones.forEach((c) => {
      [["VTV", c.vtv], ["Matafuegos", c.matafuego]].forEach(([tipo, fecha]) => {
        const st = statusFromDate(fecha);
        if (st === "vencido" || st === "proximo") {
          items.push({ tipo, sujeto: `Camión ${c.patente}`, fecha, status: st });
        }
      });
    });
    conductores.forEach((d) => {
      const st = statusFromDate(d.carnet);
      if (st === "vencido" || st === "proximo") {
        items.push({ tipo: "Carnet de conducir", sujeto: d.nombre, fecha: d.carnet, status: st });
      }
    });
    return items.sort((a, b) => (a.status === "vencido" ? -1 : 1) - (b.status === "vencido" ? -1 : 1));
  }, [camiones, conductores]);

  const totalKm = useMemo(
    () => km.reduce((acc, r) => acc + Math.max(0, (r.kmFinal || 0) - (r.kmInicial || 0)), 0),
    [km]
  );

  const activos = camiones.filter((c) => c.estado === "Activo").length;
  const vencidos = alerts.filter((a) => a.status === "vencido").length;
  const proximos = alerts.filter((a) => a.status === "proximo").length;

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <p className="page-eyebrow">Resumen general</p>
          <h2 className="page-title">Panel</h2>
        </div>
      </header>

      <div className="kpi-grid">
        <div className="kpi-card">
          <Truck size={20} />
          <p className="kpi-value">{camiones.length}</p>
          <p className="kpi-label">Camiones en flota</p>
          <p className="kpi-sub">{activos} activos</p>
        </div>
        <div className="kpi-card">
          <Users size={20} />
          <p className="kpi-value">{conductores.length}</p>
          <p className="kpi-label">Conductores</p>
          <p className="kpi-sub">registrados</p>
        </div>
        <div className="kpi-card kpi-warning">
          <Clock size={20} />
          <p className="kpi-value">{proximos}</p>
          <p className="kpi-label">Por vencer</p>
          <p className="kpi-sub">próximos 30 días</p>
        </div>
        <div className="kpi-card kpi-danger">
          <AlertTriangle size={20} />
          <p className="kpi-value">{vencidos}</p>
          <p className="kpi-label">Vencidos</p>
          <p className="kpi-sub">requieren acción</p>
        </div>
        <div className="kpi-card">
          <Gauge size={20} />
          <p className="kpi-value">{totalKm.toLocaleString("es-AR")}</p>
          <p className="kpi-label">Km registrados</p>
          <p className="kpi-sub">total acumulado</p>
        </div>
      </div>

      <section className="panel">
        <div className="panel-header">
          <h3>Alertas de vencimiento</h3>
          <span className="panel-sub">VTV, matafuegos y carnet de conducir</span>
        </div>
        {alerts.length === 0 ? (
          <EmptyState icon={CheckCircle2} title="Todo en orden" hint="No hay vencimientos próximos ni vencidos." />
        ) : (
          <ul className="alert-list">
            {alerts.map((a, i) => (
              <li key={i} className="alert-row" style={{ borderLeftColor: STATUS_META[a.status].color }}>
                <div>
                  <p className="alert-subject">{a.sujeto}</p>
                  <p className="alert-type">{a.tipo} · vence {formatDate(a.fecha)}</p>
                </div>
                <StatusPill status={a.status} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

// ---------- Flota ----------
function Flota({ camiones, setCamiones, canEdit }) {
  const [editing, setEditing] = useState(null);
  const [tipoFiltro, setTipoFiltro] = useState("todas");
  const blank = { patente: "", marca: "", modelo: "", anio: "", estado: "Activo", vtv: "", matafuego: "", tipo: "Tractora" };

  const save = (data) => {
    if (data.id) {
      setCamiones((prev) => prev.map((c) => (c.id === data.id ? data : c)));
    } else {
      setCamiones((prev) => [...prev, { ...data, id: "c" + Date.now() }]);
    }
    setEditing(null);
  };

  const remove = (id) => setCamiones((prev) => prev.filter((c) => c.id !== id));

  const nuevaUnidad = (tipo) => setEditing({ ...blank, tipo });

  const lista = camiones.filter((c) => {
    if (tipoFiltro === "todas") return true;
    // las unidades viejas sin tipo se consideran Tractora por defecto
    const t = c.tipo || "Tractora";
    return t === tipoFiltro;
  });

  const tractoras = camiones.filter((c) => (c.tipo || "Tractora") === "Tractora").length;
  const arrastres = camiones.filter((c) => c.tipo === "Arrastre").length;

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <p className="page-eyebrow">Vehículos</p>
          <h2 className="page-title">Flota</h2>
        </div>
        {canEdit && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button className="btn btn-primary" onClick={() => nuevaUnidad("Tractora")}>
              <Plus size={16} /> Agregar unidad tractora
            </button>
            <button className="btn btn-ghost" onClick={() => nuevaUnidad("Arrastre")}>
              <Plus size={16} /> Agregar unidad de arrastre
            </button>
          </div>
        )}
      </header>

      <div className="filter-bar">
        <Field label="Tipo de unidad">
          <select value={tipoFiltro} onChange={(e) => setTipoFiltro(e.target.value)}>
            <option value="todas">Todas las unidades ({camiones.length})</option>
            <option value="Tractora">Tractoras ({tractoras})</option>
            <option value="Arrastre">De arrastre ({arrastres})</option>
          </select>
        </Field>
      </div>

      {lista.length === 0 ? (
        <EmptyState icon={Truck} title="No hay unidades" hint="Agrega la primera unidad de la flota." />
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Patente</th><th>Tipo</th><th>Marca / Modelo</th><th>Año</th><th>Estado</th><th>VTV</th><th>Matafuegos</th>
                {canEdit && <th aria-label="Acciones" />}
              </tr>
            </thead>
            <tbody>
              {lista.map((c) => {
                const tipo = c.tipo || "Tractora";
                return (
                <tr key={c.id}>
                  <td className="mono">{c.patente}</td>
                  <td>
                    <span className={`tag ${tipo === "Arrastre" ? "tag-arrastre" : "tag-tractora"}`}>
                      {tipo === "Arrastre" ? "Arrastre" : "Tractora"}
                    </span>
                  </td>
                  <td>{c.marca} {c.modelo}</td>
                  <td className="mono">{c.anio}</td>
                  <td><span className={`tag tag-${c.estado === "Activo" ? "ok" : "neutral"}`}>{c.estado}</span></td>
                  <td><StatusPill status={statusFromDate(c.vtv)} /> <span className="mono cell-date">{formatDate(c.vtv)}</span></td>
                  <td><StatusPill status={statusFromDate(c.matafuego)} /> <span className="mono cell-date">{formatDate(c.matafuego)}</span></td>
                  {canEdit && (
                    <td className="actions-cell">
                      <button className="icon-btn" onClick={() => setEditing(c)} aria-label="Editar"><Pencil size={15} /></button>
                      <button className="icon-btn icon-btn-danger" onClick={() => remove(c.id)} aria-label="Eliminar"><Trash2 size={15} /></button>
                    </td>
                  )}
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {editing && (
        <Modal
          title={editing.id
            ? `Editar ${(editing.tipo || "Tractora") === "Arrastre" ? "unidad de arrastre" : "unidad tractora"}`
            : `Agregar ${editing.tipo === "Arrastre" ? "unidad de arrastre" : "unidad tractora"}`}
          onClose={() => setEditing(null)}
        >
          <CamionForm initial={editing} onSave={save} />
        </Modal>
      )}
    </div>
  );
}

function CamionForm({ initial, onSave }) {
  const [form, setForm] = useState(initial);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  return (
    <form className="form-grid" onSubmit={(e) => { e.preventDefault(); onSave(form); }}>
      <Field label="Tipo de unidad">
        <select value={form.tipo || "Tractora"} onChange={set("tipo")}>
          <option value="Tractora">Unidad tractora (camión)</option>
          <option value="Arrastre">Unidad de arrastre (semi / acoplado)</option>
        </select>
      </Field>
      <Field label="Patente"><input required value={form.patente} onChange={set("patente")} placeholder="AB123CD" /></Field>
      <Field label="Marca"><input required value={form.marca} onChange={set("marca")} placeholder="Scania" /></Field>
      <Field label="Modelo"><input required value={form.modelo} onChange={set("modelo")} placeholder="R450" /></Field>
      <Field label="Año"><input type="number" value={form.anio} onChange={set("anio")} placeholder="2020" /></Field>
      <Field label="Estado">
        <select value={form.estado} onChange={set("estado")}>
          <option>Activo</option>
          <option>Taller</option>
          <option>Inactivo</option>
        </select>
      </Field>
      <Field label="Vencimiento VTV"><input type="date" value={form.vtv} onChange={set("vtv")} /></Field>
      <Field label="Vencimiento matafuegos"><input type="date" value={form.matafuego} onChange={set("matafuego")} /></Field>
      <div className="form-actions">
        <button type="submit" className="btn btn-primary">Guardar</button>
      </div>
    </form>
  );
}

// ---------- Conductores ----------
function Conductores({ conductores, setConductores, camiones, canEdit }) {
  const [editing, setEditing] = useState(null);
  const blank = { nombre: "", dni: "", telefono: "", carnet: "", camionId: "" };

  const save = (data) => {
    if (data.id) {
      setConductores((prev) => prev.map((d) => (d.id === data.id ? data : d)));
    } else {
      setConductores((prev) => [...prev, { ...data, id: "d" + Date.now() }]);
    }
    setEditing(null);
  };
  const remove = (id) => setConductores((prev) => prev.filter((d) => d.id !== id));
  const camionLabel = (id) => {
    const c = camiones.find((c) => c.id === id);
    return c ? c.patente : "Sin asignar";
  };

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <p className="page-eyebrow">Personal</p>
          <h2 className="page-title">Conductores</h2>
        </div>
        {canEdit && (
          <button className="btn btn-primary" onClick={() => setEditing(blank)}>
            <Plus size={16} /> Agregar conductor
          </button>
        )}
      </header>

      {conductores.length === 0 ? (
        <EmptyState icon={Users} title="No hay conductores" hint="Agrega el primer conductor." />
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Nombre</th><th>DNI</th><th>Teléfono</th><th>Camión asignado</th><th>Carnet de conducir</th>
                {canEdit && <th aria-label="Acciones" />}
              </tr>
            </thead>
            <tbody>
              {conductores.map((d) => (
                <tr key={d.id}>
                  <td>{d.nombre}</td>
                  <td className="mono">{d.dni}</td>
                  <td className="mono">{d.telefono}</td>
                  <td className="mono">{camionLabel(d.camionId)}</td>
                  <td><StatusPill status={statusFromDate(d.carnet)} /> <span className="mono cell-date">{formatDate(d.carnet)}</span></td>
                  {canEdit && (
                    <td className="actions-cell">
                      <button className="icon-btn" onClick={() => setEditing(d)} aria-label="Editar"><Pencil size={15} /></button>
                      <button className="icon-btn icon-btn-danger" onClick={() => remove(d.id)} aria-label="Eliminar"><Trash2 size={15} /></button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing && (
        <Modal title={editing.id ? "Editar conductor" : "Agregar conductor"} onClose={() => setEditing(null)}>
          <ConductorForm initial={editing} onSave={save} camiones={camiones} />
        </Modal>
      )}
    </div>
  );
}

function ConductorForm({ initial, onSave, camiones }) {
  const [form, setForm] = useState(initial);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  return (
    <form className="form-grid" onSubmit={(e) => { e.preventDefault(); onSave(form); }}>
      <Field label="Nombre completo"><input required value={form.nombre} onChange={set("nombre")} placeholder="Juan Pérez" /></Field>
      <Field label="DNI"><input required value={form.dni} onChange={set("dni")} placeholder="30.123.456" /></Field>
      <Field label="Teléfono"><input value={form.telefono} onChange={set("telefono")} placeholder="11-1234-5678" /></Field>
      <Field label="Camión asignado">
        <select value={form.camionId} onChange={set("camionId")}>
          <option value="">Sin asignar</option>
          {camiones.map((c) => <option key={c.id} value={c.id}>{c.patente} — {c.marca} {c.modelo}</option>)}
        </select>
      </Field>
      <Field label="Vencimiento carnet de conducir"><input type="date" value={form.carnet} onChange={set("carnet")} /></Field>
      <div className="form-actions">
        <button type="submit" className="btn btn-primary">Guardar</button>
      </div>
    </form>
  );
}

// ---------- Vencimientos ----------
function Vencimientos({ camiones, conductores }) {
  const rows = useMemo(() => {
    const list = [];
    camiones.forEach((c) => {
      list.push({ sujeto: `Camión ${c.patente}`, tipo: "VTV", fecha: c.vtv, status: statusFromDate(c.vtv) });
      list.push({ sujeto: `Camión ${c.patente}`, tipo: "Matafuegos", fecha: c.matafuego, status: statusFromDate(c.matafuego) });
    });
    conductores.forEach((d) => {
      list.push({ sujeto: d.nombre, tipo: "Carnet de conducir", fecha: d.carnet, status: statusFromDate(d.carnet) });
    });
    const order = { vencido: 0, proximo: 1, vigente: 2, "sin-dato": 3 };
    return list.sort((a, b) => order[a.status] - order[b.status]);
  }, [camiones, conductores]);

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <p className="page-eyebrow">Documentación</p>
          <h2 className="page-title">Vencimientos</h2>
        </div>
      </header>

      <div className="legend-row">
        {Object.entries(STATUS_META).map(([key, meta]) => (
          <span key={key} className="legend-item">
            <span className="status-dot" style={{ background: meta.color }} />
            {meta.label}
          </span>
        ))}
      </div>

      <div className="table-wrap">
        <table className="data-table">
          <thead><tr><th>Referencia</th><th>Trámite</th><th>Vencimiento</th><th>Estado</th></tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} style={{ borderLeftColor: STATUS_META[r.status].color }} className="row-flagged">
                <td>{r.sujeto}</td>
                <td>{r.tipo}</td>
                <td className="mono">{formatDate(r.fecha)}</td>
                <td><StatusPill status={r.status} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------- Planilla de Km ----------
const MESES = [
  "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
  "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre",
];

function PlanillaKm({ km, setKm, camiones, conductores, canEdit, empresa }) {
  const [editing, setEditing] = useState(null);
  const [printView, setPrintView] = useState(null); // { camionId, mes, anio }
  const blank = {
    fecha: todayISO(), camionId: camiones[0]?.id || "", conductorId: conductores[0]?.id || "",
    origen: "", destino: "", kmInicial: "", kmFinal: "", carga: "",
    horaSalida: "", fechaLlegada: todayISO(), horaLlegada: "",
    controlDescarga: "", permanencia: "", cruceFrontera: "No",
    km120: "", km140: "", km100: "",
  };

  const now = new Date();
  const [mesFiltro, setMesFiltro] = useState(now.getMonth());
  const [anioFiltro, setAnioFiltro] = useState(now.getFullYear());
  const [camionFiltro, setCamionFiltro] = useState("todos");

  const save = (data) => {
    const payload = { ...data, kmInicial: Number(data.kmInicial), kmFinal: Number(data.kmFinal) };
    if (data.id) {
      setKm((prev) => prev.map((r) => (r.id === data.id ? payload : r)));
    } else {
      setKm((prev) => [...prev, { ...payload, id: "k" + Date.now() }]);
    }
    setEditing(null);
  };
  const remove = (id) => setKm((prev) => prev.filter((r) => r.id !== id));

  const label = (list, id) => {
    const item = list.find((x) => x.id === id);
    if (!item) return "—";
    return item.patente || item.nombre;
  };

  const totalsByCamion = useMemo(() => {
    const totals = {};
    km.forEach((r) => {
      const recorrido = Math.max(0, (r.kmFinal || 0) - (r.kmInicial || 0));
      totals[r.camionId] = (totals[r.camionId] || 0) + recorrido;
    });
    return totals;
  }, [km]);

  const filteredKm = useMemo(() => {
    return km.filter((r) => {
      const d = new Date(r.fecha);
      const sameMonth = d.getMonth() === mesFiltro && d.getFullYear() === anioFiltro;
      const sameCamion = camionFiltro === "todos" || r.camionId === camionFiltro;
      return sameMonth && sameCamion;
    }).sort((a, b) => a.fecha.localeCompare(b.fecha));
  }, [km, mesFiltro, anioFiltro, camionFiltro]);

  if (printView) {
    return (
      <PlanillaImprimible
        registros={printView.registros}
        camion={printView.camion}
        camiones={camiones}
        conductores={conductores}
        mes={printView.mes}
        anio={printView.anio}
        empresa={empresa}
        onClose={() => setPrintView(null)}
      />
    );
  }

  const abrirImpresion = () => {
    const camion = camionFiltro === "todos" ? null : camiones.find((c) => c.id === camionFiltro);
    setPrintView({
      registros: filteredKm,
      camion,
      mes: MESES[mesFiltro],
      anio: anioFiltro,
    });
  };

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <p className="page-eyebrow">Registro y planilla</p>
          <h2 className="page-title">Viajes</h2>
        </div>
        {canEdit && (
          <button className="btn btn-primary" onClick={() => setEditing(blank)} disabled={!camiones.length}>
            <Plus size={16} /> Registrar viaje
          </button>
        )}
      </header>

      <div className="kpi-grid kpi-grid-compact">
        {camiones.map((c) => (
          <div className="kpi-card" key={c.id}>
            <Truck size={18} />
            <p className="kpi-value">{(totalsByCamion[c.id] || 0).toLocaleString("es-AR")}</p>
            <p className="kpi-label">{c.patente}</p>
            <p className="kpi-sub">km recorridos (total)</p>
          </div>
        ))}
      </div>

      <div className="filter-bar">
        <Field label="Mes">
          <select value={mesFiltro} onChange={(e) => setMesFiltro(Number(e.target.value))}>
            {MESES.map((m, i) => <option key={m} value={i}>{m}</option>)}
          </select>
        </Field>
        <Field label="Año">
          <input type="number" value={anioFiltro} onChange={(e) => setAnioFiltro(Number(e.target.value))} />
        </Field>
        <Field label="Camión">
          <select value={camionFiltro} onChange={(e) => setCamionFiltro(e.target.value)}>
            <option value="todos">Todos los camiones</option>
            {camiones.map((c) => <option key={c.id} value={c.id}>{c.patente} — {c.marca} {c.modelo}</option>)}
          </select>
        </Field>
        <button className="btn btn-ghost btn-print" onClick={abrirImpresion} disabled={filteredKm.length === 0}>
          <Printer size={16} /> Ver planilla para imprimir
        </button>
      </div>

      {filteredKm.length === 0 ? (
        <EmptyState icon={Gauge} title="Sin registros este mes" hint="No hay viajes cargados para el período y camión seleccionados." />
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Fecha</th><th>Camión</th><th>Conductor</th><th>Origen → Destino</th><th>Km inicial</th><th>Km final</th><th>Recorrido</th><th>Carga</th>
                {canEdit && <th aria-label="Acciones" />}
              </tr>
            </thead>
            <tbody>
              {filteredKm.map((r) => (
                <tr key={r.id}>
                  <td className="mono">{formatDate(r.fecha)}</td>
                  <td className="mono">{label(camiones, r.camionId)}</td>
                  <td>{label(conductores, r.conductorId)}</td>
                  <td>{r.origen} <ChevronRight size={13} className="inline-icon" /> {r.destino}</td>
                  <td className="mono">{r.kmInicial.toLocaleString("es-AR")}</td>
                  <td className="mono">{r.kmFinal.toLocaleString("es-AR")}</td>
                  <td className="mono cell-strong">{Math.max(0, r.kmFinal - r.kmInicial).toLocaleString("es-AR")}</td>
                  <td>{r.carga || "—"}</td>
                  {canEdit && (
                    <td className="actions-cell">
                      <button className="icon-btn" onClick={() => setEditing(r)} aria-label="Editar"><Pencil size={15} /></button>
                      <button className="icon-btn icon-btn-danger" onClick={() => remove(r.id)} aria-label="Eliminar"><Trash2 size={15} /></button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing && (
        <Modal title={editing.id ? "Editar viaje" : "Registrar viaje"} onClose={() => setEditing(null)}>
          <KmForm initial={editing} onSave={save} camiones={camiones} conductores={conductores} />
        </Modal>
      )}
    </div>
  );
}

// ---------- Vista imprimible: Planilla de Contralor de Kilometraje (CCT 40/89) ----------
function PlanillaImprimible({ registros, camion, camiones, conductores, mes, anio, empresa, onClose }) {
  const driverFor = (id) => conductores.find((d) => d.id === id);
  const camionFor = (id) => camiones.find((c) => c.id === id);

  // Group rows by camión when "todos" is selected, to keep the official one-truck-per-sheet format
  const groups = useMemo(() => {
    if (camion) return [{ camion, rows: registros }];
    const map = {};
    registros.forEach((r) => {
      map[r.camionId] = map[r.camionId] || [];
      map[r.camionId].push(r);
    });
    return Object.entries(map).map(([camionId, rows]) => ({
      camion: camionFor(camionId) || { patente: camionId },
      rows,
    }));
  }, [camion, registros]);

  return (
    <div className="print-screen">
      <div className="print-toolbar no-print">
        <button className="btn btn-ghost" onClick={onClose}><X size={16} /> Cerrar</button>
        <button className="btn btn-primary" onClick={() => window.print()}><Printer size={16} /> Imprimir</button>
      </div>

      {groups.map((g, gi) => {
        const conductoresDelMes = [...new Set(g.rows.map((r) => r.conductorId))]
          .map((id) => driverFor(id)?.nombre)
          .filter(Boolean);
        const groupTotal = g.rows.reduce((acc, r) => acc + Math.max(0, (r.kmFinal || 0) - (r.kmInicial || 0)), 0);

        return (
          <div className="print-sheet" key={gi}>
            <div className="print-header">
              <p className="print-eyebrow">Convención Colectiva de Trabajo Nº 40/89 — Items: 4.2.3; 4.2.4; 4.2.5; 4.2.6; 4.2.17 y 6.1.2</p>
              <h1 className="print-title">Planilla de Contralor de Kilometraje Recorrido</h1>
            </div>

            <div className="print-meta">
              <div><span className="print-meta-label">Nombre de la Firma Empleadora y/o Empleador:</span> {empresa?.razonSocial || "—"}</div>
              <div><span className="print-meta-label">Nº:</span> &nbsp;</div>
              <div><span className="print-meta-label">Nombre del Conductor:</span> {conductoresDelMes.join(", ") || "—"}</div>
              <div><span className="print-meta-label">Nº de Patente del Camión:</span> {g.camion?.patente || "—"}</div>
              <div className="print-meta-period"><span className="print-meta-label">Período:</span> {mes} de {anio}</div>
            </div>

            <table className="print-table print-table-oficial">
              <thead>
                <tr>
                  <th rowSpan={2}>Día</th>
                  <th rowSpan={2}>Fecha</th>
                  <th rowSpan={2}>Sale de</th>
                  <th rowSpan={2}>Día</th>
                  <th rowSpan={2}>Fecha</th>
                  <th rowSpan={2}>Llega a</th>
                  <th rowSpan={2}>Km.<br/>recorridos</th>
                  <th rowSpan={2}>Control de<br/>descarga</th>
                  <th rowSpan={2}>Permanen.<br/>F/Residencia y<br/>S/Presencia</th>
                  <th rowSpan={2}>Cruce de<br/>frontera</th>
                  <th colSpan={3}>Km. recorridos</th>
                </tr>
                <tr>
                  <th>Coeficiente<br/>1,20</th>
                  <th>Coeficiente<br/>1,40</th>
                  <th>al 100%</th>
                </tr>
              </thead>
              <tbody>
                {g.rows.map((r) => (
                  <tr key={r.id}>
                    <td>{diaSemana(r.fecha)}</td>
                    <td className="mono">{formatDate(r.fecha)}</td>
                    <td>{r.origen}{r.horaSalida ? ` (${r.horaSalida})` : ""}</td>
                    <td>{diaSemana(r.fechaLlegada || r.fecha)}</td>
                    <td className="mono">{formatDate(r.fechaLlegada || r.fecha)}</td>
                    <td>{r.destino}{r.horaLlegada ? ` (${r.horaLlegada})` : ""}</td>
                    <td className="mono">{Math.max(0, r.kmFinal - r.kmInicial).toLocaleString("es-AR")}</td>
                    <td>{r.controlDescarga || ""}</td>
                    <td>{r.permanencia || ""}</td>
                    <td>{r.cruceFrontera === "Sí" ? "Sí" : ""}</td>
                    <td className="mono">{r.km120 || ""}</td>
                    <td className="mono">{r.km140 || ""}</td>
                    <td className="mono">{r.km100 || ""}</td>
                  </tr>
                ))}
                {/* blank rows for manual entries, matching the printed sheet format */}
                {Array.from({ length: Math.max(0, 8 - g.rows.length) }).map((_, i) => (
                  <tr key={`blank-${i}`} className="print-blank-row">
                    <td>&nbsp;</td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={6} className="print-total-label">TOTALES</td>
                  <td className="mono print-total-value">{groupTotal.toLocaleString("es-AR")}</td>
                  <td colSpan={3}></td>
                  <td className="mono print-total-value">{sumField(g.rows, "km120")}</td>
                  <td className="mono print-total-value">{sumField(g.rows, "km140")}</td>
                  <td className="mono print-total-value">{sumField(g.rows, "km100")}</td>
                </tr>
              </tfoot>
            </table>

            <p className="print-note">
              El conductor deberá llevar consigo durante el viaje la última planilla liquidada, exhibiéndola ante todo
              requerimiento de la autoridad de aplicación. La presente se confecciona por duplicado para conformidad de
              ambas partes.
            </p>

            <div className="print-signatures">
              <div className="print-sig">
                <div className="print-sig-line" />
                <p>Conformidad del Empleador</p>
              </div>
              <div className="print-sig">
                <div className="print-sig-line" />
                <p>Conformidad del Trabajador</p>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function KmForm({ initial, onSave, camiones, conductores }) {
  const [form, setForm] = useState(initial);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  return (
    <form className="form-grid" onSubmit={(e) => { e.preventDefault(); onSave(form); }}>
      <Field label="Camión">
        <select required value={form.camionId} onChange={set("camionId")}>
          {camiones.map((c) => <option key={c.id} value={c.id}>{c.patente} — {c.marca} {c.modelo}</option>)}
        </select>
      </Field>
      <Field label="Conductor">
        <select required value={form.conductorId} onChange={set("conductorId")}>
          {conductores.map((d) => <option key={d.id} value={d.id}>{d.nombre}</option>)}
        </select>
      </Field>

      <p className="form-section-title">Sale de</p>
      <Field label="Día / Fecha de salida"><input type="date" required value={form.fecha} onChange={set("fecha")} /></Field>
      <Field label="Hora de salida"><input type="time" value={form.horaSalida} onChange={set("horaSalida")} /></Field>
      <Field label="Origen"><input required value={form.origen} onChange={set("origen")} placeholder="Buenos Aires" /></Field>

      <p className="form-section-title">Llega a</p>
      <Field label="Día / Fecha de llegada"><input type="date" value={form.fechaLlegada} onChange={set("fechaLlegada")} /></Field>
      <Field label="Hora de llegada"><input type="time" value={form.horaLlegada} onChange={set("horaLlegada")} /></Field>
      <Field label="Destino"><input required value={form.destino} onChange={set("destino")} placeholder="Rosario" /></Field>

      <p className="form-section-title">Kilometraje</p>
      <Field label="Km inicial (odómetro)"><input type="number" required value={form.kmInicial} onChange={set("kmInicial")} placeholder="100000" /></Field>
      <Field label="Km final (odómetro)"><input type="number" required value={form.kmFinal} onChange={set("kmFinal")} placeholder="100350" /></Field>
      <Field label="Km recorridos al 100% (normal)"><input type="number" value={form.km100} onChange={set("km100")} placeholder="0" /></Field>
      <Field label="Km recorridos coef. 1,20"><input type="number" value={form.km120} onChange={set("km120")} placeholder="0" /></Field>
      <Field label="Km recorridos coef. 1,40"><input type="number" value={form.km140} onChange={set("km140")} placeholder="0" /></Field>

      <p className="form-section-title">Otros datos del convenio</p>
      <Field label="Control de descarga"><input value={form.controlDescarga} onChange={set("controlDescarga")} placeholder="Ej: Conforme" /></Field>
      <Field label="Permanencia (fuera de residencia / sin presencia)"><input value={form.permanencia} onChange={set("permanencia")} placeholder="Ej: 5 hs" /></Field>
      <Field label="Cruce de frontera">
        <select value={form.cruceFrontera} onChange={set("cruceFrontera")}>
          <option value="No">No</option>
          <option value="Sí">Sí</option>
        </select>
      </Field>
      <Field label="Carga / Mercadería transportada"><input value={form.carga} onChange={set("carga")} placeholder="Ej: Materiales de construcción" /></Field>
      <div className="form-actions">
        <button type="submit" className="btn btn-primary">Guardar</button>
      </div>
    </form>
  );
}

// ---------- Reparaciones ----------
function EstadoPill({ estado }) {
  const meta = REPARACION_ESTADO_META[estado] || REPARACION_ESTADO_META["Pendiente"];
  return (
    <span className="status-pill" style={{ color: meta.color, background: meta.bg, borderColor: meta.color }}>
      <span className="status-dot" style={{ background: meta.color }} />
      {estado}
    </span>
  );
}

function Reparaciones({ reparaciones, setReparaciones, camiones, canEdit }) {
  const [editing, setEditing] = useState(null);
  const [vistaFiltro, setVistaFiltro] = useState("todas"); // "todas" | camionId
  const [estadoFiltro, setEstadoFiltro] = useState("todos");

  const blank = {
    camionId: camiones[0]?.id || "", fecha: todayISO(), fechaEgreso: "",
    descripcion: "", taller: "", costo: "", km: "",
    repuestos: "", proximaRevision: "", estado: "Pendiente",
  };

  const save = (data) => {
    const payload = { ...data, costo: data.costo !== "" ? Number(data.costo) : "", km: data.km !== "" ? Number(data.km) : "" };
    if (data.id) {
      setReparaciones((prev) => prev.map((r) => (r.id === data.id ? payload : r)));
    } else {
      setReparaciones((prev) => [...prev, { ...payload, id: "rep" + Date.now() }]);
    }
    setEditing(null);
  };
  const remove = (id) => setReparaciones((prev) => prev.filter((r) => r.id !== id));

  const camionLabel = (id) => {
    const c = camiones.find((c) => c.id === id);
    return c ? `${c.patente} — ${c.marca} ${c.modelo}` : "—";
  };

  const filtered = useMemo(() => {
    return reparaciones
      .filter((r) => vistaFiltro === "todas" || r.camionId === vistaFiltro)
      .filter((r) => estadoFiltro === "todos" || r.estado === estadoFiltro)
      .sort((a, b) => b.fecha.localeCompare(a.fecha));
  }, [reparaciones, vistaFiltro, estadoFiltro]);

  // Totals per camión
  const totalPorCamion = useMemo(() => {
    const t = {};
    reparaciones.forEach((r) => {
      t[r.camionId] = (t[r.camionId] || 0) + (Number(r.costo) || 0);
    });
    return t;
  }, [reparaciones]);

  const enProceso = reparaciones.filter((r) => r.estado === "En proceso").length;
  const pendientes = reparaciones.filter((r) => r.estado === "Pendiente").length;

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <p className="page-eyebrow">Mantenimiento</p>
          <h2 className="page-title">Reparaciones</h2>
        </div>
        {canEdit && (
          <button className="btn btn-primary" onClick={() => setEditing(blank)} disabled={!camiones.length}>
            <Plus size={16} /> Nueva reparación
          </button>
        )}
      </header>

      {/* KPIs */}
      <div className="kpi-grid">
        <div className="kpi-card kpi-warning">
          <Wrench size={20} />
          <p className="kpi-value">{enProceso}</p>
          <p className="kpi-label">En proceso</p>
          <p className="kpi-sub">unidades en taller</p>
        </div>
        <div className="kpi-card">
          <Clock size={20} />
          <p className="kpi-value">{pendientes}</p>
          <p className="kpi-label">Pendientes</p>
          <p className="kpi-sub">sin iniciar</p>
        </div>
        <div className="kpi-card">
          <CheckCircle2 size={20} />
          <p className="kpi-value">{reparaciones.filter((r) => r.estado === "Finalizada").length}</p>
          <p className="kpi-label">Finalizadas</p>
          <p className="kpi-sub">historial completo</p>
        </div>
        <div className="kpi-card">
          <Wrench size={20} />
          <p className="kpi-value">{reparaciones.length}</p>
          <p className="kpi-label">Total registros</p>
          <p className="kpi-sub">todas las unidades</p>
        </div>
      </div>

      {/* Resumen por unidad */}
      <section className="panel rep-resumen">
        <div className="panel-header">
          <h3>Costo por unidad</h3>
          <span className="panel-sub">total histórico de reparaciones</span>
        </div>
        {camiones.length === 0 ? (
          <p style={{ padding: "16px 20px", color: "var(--text-dim)", fontSize: 13 }}>Sin camiones cargados.</p>
        ) : (
          <ul className="rep-unit-list">
            {camiones.map((c) => {
              const total = totalPorCamion[c.id] || 0;
              const cuenta = reparaciones.filter((r) => r.camionId === c.id).length;
              const enProcesoU = reparaciones.filter((r) => r.camionId === c.id && r.estado === "En proceso").length;
              return (
                <li key={c.id} className="rep-unit-row">
                  <div className="rep-unit-info">
                    <Truck size={15} />
                    <div>
                      <p className="rep-unit-patente">{c.patente}</p>
                      <p className="rep-unit-modelo">{c.marca} {c.modelo} · {cuenta} reparación{cuenta !== 1 ? "es" : ""}</p>
                    </div>
                    {enProcesoU > 0 && <span className="tag" style={{ background: "rgba(88,166,255,0.14)", color: "#58A6FF", fontSize: 11, padding: "2px 8px", borderRadius: 100 }}>En taller</span>}
                  </div>
                  <div className="rep-unit-cost">
                    <p className="rep-unit-total">$ {total.toLocaleString("es-AR")}</p>
                    <button
                      className="btn btn-ghost"
                      style={{ fontSize: 12, padding: "4px 10px" }}
                      onClick={() => { setVistaFiltro(c.id); setEstadoFiltro("todos"); }}
                    >
                      Ver detalle →
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Filtros */}
      <div className="filter-bar" style={{ marginTop: 20 }}>
        <Field label="Unidad">
          <select value={vistaFiltro} onChange={(e) => setVistaFiltro(e.target.value)}>
            <option value="todas">Todas las unidades</option>
            {camiones.map((c) => <option key={c.id} value={c.id}>{c.patente} — {c.marca} {c.modelo}</option>)}
          </select>
        </Field>
        <Field label="Estado">
          <select value={estadoFiltro} onChange={(e) => setEstadoFiltro(e.target.value)}>
            <option value="todos">Todos los estados</option>
            {REPARACION_ESTADOS.map((e) => <option key={e} value={e}>{e}</option>)}
          </select>
        </Field>
        {vistaFiltro !== "todas" && (
          <button className="btn btn-ghost" style={{ alignSelf: "flex-end" }} onClick={() => setVistaFiltro("todas")}>
            <X size={14} /> Quitar filtro
          </button>
        )}
      </div>

      {/* Tabla */}
      {filtered.length === 0 ? (
        <EmptyState icon={Wrench} title="Sin reparaciones" hint="No hay registros para los filtros seleccionados." />
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Unidad</th>
                <th>Ingreso</th>
                <th>Egreso</th>
                <th>Descripción</th>
                <th>Taller / Proveedor</th>
                <th>Km</th>
                <th>Costo</th>
                <th>Estado</th>
                {canEdit && <th aria-label="Acciones" />}
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => (
                <tr key={r.id}>
                  <td className="mono">{camionLabel(r.camionId)}</td>
                  <td className="mono">{formatDate(r.fecha)}</td>
                  <td className="mono">{r.fechaEgreso ? formatDate(r.fechaEgreso) : <span style={{ color: "var(--text-dim)" }}>—</span>}</td>
                  <td className="rep-desc">
                    <p>{r.descripcion}</p>
                    {r.repuestos && <p className="rep-repuestos">Repuestos: {r.repuestos}</p>}
                    {r.proximaRevision && <p className="rep-repuestos">Próx. revisión: {formatDate(r.proximaRevision)}</p>}
                  </td>
                  <td>{r.taller || "—"}</td>
                  <td className="mono">{r.km ? Number(r.km).toLocaleString("es-AR") : "—"}</td>
                  <td className="mono cell-strong">{r.costo !== "" && r.costo !== undefined ? `$ ${Number(r.costo).toLocaleString("es-AR")}` : "—"}</td>
                  <td><EstadoPill estado={r.estado} /></td>
                  {canEdit && (
                    <td className="actions-cell">
                      <button className="icon-btn" onClick={() => setEditing(r)} aria-label="Editar"><Pencil size={15} /></button>
                      <button className="icon-btn icon-btn-danger" onClick={() => remove(r.id)} aria-label="Eliminar"><Trash2 size={15} /></button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing && (
        <Modal title={editing.id ? "Editar reparación" : "Nueva reparación"} onClose={() => setEditing(null)}>
          <ReparacionForm initial={editing} onSave={save} camiones={camiones} />
        </Modal>
      )}
    </div>
  );
}

function ReparacionForm({ initial, onSave, camiones }) {
  const [form, setForm] = useState(initial);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  return (
    <form className="form-grid" onSubmit={(e) => { e.preventDefault(); onSave(form); }}>
      <Field label="Unidad">
        <select required value={form.camionId} onChange={set("camionId")}>
          {camiones.map((c) => <option key={c.id} value={c.id}>{c.patente} — {c.marca} {c.modelo}</option>)}
        </select>
      </Field>
      <Field label="Estado">
        <select value={form.estado} onChange={set("estado")}>
          {REPARACION_ESTADOS.map((e) => <option key={e} value={e}>{e}</option>)}
        </select>
      </Field>
      <Field label="Fecha de ingreso al taller"><input type="date" required value={form.fecha} onChange={set("fecha")} /></Field>
      <Field label="Fecha de egreso del taller"><input type="date" value={form.fechaEgreso} onChange={set("fechaEgreso")} /></Field>
      <Field label="Km al momento de la reparación"><input type="number" value={form.km} onChange={set("km")} placeholder="150000" /></Field>
      <Field label="Costo / Presupuesto ($)"><input type="number" value={form.costo} onChange={set("costo")} placeholder="0" /></Field>
      <Field label="Descripción del trabajo realizado">
        <input required value={form.descripcion} onChange={set("descripcion")} placeholder="Ej: Cambio de frenos delanteros" />
      </Field>
      <Field label="Taller / Proveedor externo"><input value={form.taller} onChange={set("taller")} placeholder="Ej: Taller Mecánico López" /></Field>
      <Field label="Repuestos utilizados"><input value={form.repuestos} onChange={set("repuestos")} placeholder="Ej: Pastillas Bosch x4, Disco 280mm x2" /></Field>
      <Field label="Fecha próxima revisión"><input type="date" value={form.proximaRevision} onChange={set("proximaRevision")} /></Field>
      <div className="form-actions">
        <button type="submit" className="btn btn-primary">Guardar</button>
      </div>
    </form>
  );
}

// ---------- Combustible ----------
function Combustible({ combustible, setCombustible, camiones, conductores, canEdit }) {
  const [editing, setEditing] = useState(null);
  const [camionFiltro, setCamionFiltro] = useState("todos");

  const blank = {
    camionId: camiones[0]?.id || "", conductorId: conductores[0]?.id || "", fecha: todayISO(),
    litros: "", precioLitro: "", km: "", estacion: "", tanqueLleno: true,
  };

  const save = (data) => {
    const payload = {
      ...data,
      litros: data.litros !== "" ? Number(data.litros) : "",
      precioLitro: data.precioLitro !== "" ? Number(data.precioLitro) : "",
      km: data.km !== "" ? Number(data.km) : "",
    };
    if (data.id) {
      setCombustible((prev) => prev.map((r) => (r.id === data.id ? payload : r)));
    } else {
      setCombustible((prev) => [...prev, { ...payload, id: "f" + Date.now() }]);
    }
    setEditing(null);
  };
  const remove = (id) => setCombustible((prev) => prev.filter((r) => r.id !== id));

  const label = (list, id, field) => {
    const item = list.find((x) => x.id === id);
    return item ? item[field] : "—";
  };

  const filtered = useMemo(() => {
    return combustible
      .filter((r) => camionFiltro === "todos" || r.camionId === camionFiltro)
      .sort((a, b) => b.fecha.localeCompare(a.fecha));
  }, [combustible, camionFiltro]);

  // Rendimiento km/litro por camión: usa diferencia de odómetro entre cargas consecutivas a tanque lleno
  const rendimientoPorCamion = useMemo(() => {
    const res = {};
    camiones.forEach((c) => {
      const cargas = combustible
        .filter((r) => r.camionId === c.id && r.km && r.litros)
        .sort((a, b) => Number(a.km) - Number(b.km));
      if (cargas.length >= 2) {
        const kmRecorridos = Number(cargas[cargas.length - 1].km) - Number(cargas[0].km);
        // litros consumidos: todas las cargas menos la primera (método tanque a tanque)
        const litrosConsumidos = cargas.slice(1).reduce((acc, r) => acc + Number(r.litros), 0);
        if (kmRecorridos > 0 && litrosConsumidos > 0) {
          res[c.id] = kmRecorridos / litrosConsumidos;
        }
      }
    });
    return res;
  }, [combustible, camiones]);

  const gastoTotal = filtered.reduce((acc, r) => acc + (Number(r.litros) || 0) * (Number(r.precioLitro) || 0), 0);
  const litrosTotal = filtered.reduce((acc, r) => acc + (Number(r.litros) || 0), 0);

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <p className="page-eyebrow">Consumo</p>
          <h2 className="page-title">Combustible</h2>
        </div>
        {canEdit && (
          <button className="btn btn-primary" onClick={() => setEditing(blank)} disabled={!camiones.length}>
            <Plus size={16} /> Registrar carga
          </button>
        )}
      </header>

      <div className="kpi-grid">
        <div className="kpi-card">
          <Fuel size={20} />
          <p className="kpi-value">{litrosTotal.toLocaleString("es-AR")}</p>
          <p className="kpi-label">Litros cargados</p>
          <p className="kpi-sub">{camionFiltro === "todos" ? "toda la flota" : "unidad seleccionada"}</p>
        </div>
        <div className="kpi-card">
          <ScrollText size={20} />
          <p className="kpi-value">$ {gastoTotal.toLocaleString("es-AR")}</p>
          <p className="kpi-label">Gasto en combustible</p>
          <p className="kpi-sub">total del filtro</p>
        </div>
      </div>

      <section className="panel rep-resumen">
        <div className="panel-header">
          <h3>Rendimiento por unidad</h3>
          <span className="panel-sub">km por litro (método tanque a tanque)</span>
        </div>
        <ul className="rep-unit-list">
          {camiones.map((c) => {
            const rend = rendimientoPorCamion[c.id];
            return (
              <li key={c.id} className="rep-unit-row">
                <div className="rep-unit-info">
                  <Truck size={15} />
                  <div>
                    <p className="rep-unit-patente">{c.patente}</p>
                    <p className="rep-unit-modelo">{c.marca} {c.modelo}</p>
                  </div>
                </div>
                <div className="rep-unit-cost">
                  {rend ? (
                    <p className="rep-unit-total">{rend.toFixed(2)} <span style={{ fontSize: 12, color: "var(--text-dim)" }}>km/l</span></p>
                  ) : (
                    <p className="rep-unit-modelo" style={{ fontStyle: "italic" }}>Faltan cargas para calcular</p>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <div className="filter-bar" style={{ marginTop: 20 }}>
        <Field label="Unidad">
          <select value={camionFiltro} onChange={(e) => setCamionFiltro(e.target.value)}>
            <option value="todos">Todas las unidades</option>
            {camiones.map((c) => <option key={c.id} value={c.id}>{c.patente} — {c.marca} {c.modelo}</option>)}
          </select>
        </Field>
      </div>

      {filtered.length === 0 ? (
        <EmptyState icon={Fuel} title="Sin cargas" hint="No hay registros de combustible para el filtro seleccionado." />
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Fecha</th><th>Unidad</th><th>Conductor</th><th>Estación</th><th>Litros</th><th>Precio/litro</th><th>Total</th><th>Km</th>
                {canEdit && <th aria-label="Acciones" />}
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => (
                <tr key={r.id}>
                  <td className="mono">{formatDate(r.fecha)}</td>
                  <td className="mono">{label(camiones, r.camionId, "patente")}</td>
                  <td>{label(conductores, r.conductorId, "nombre")}</td>
                  <td>{r.estacion || "—"}</td>
                  <td className="mono">{Number(r.litros).toLocaleString("es-AR")} l</td>
                  <td className="mono">$ {Number(r.precioLitro).toLocaleString("es-AR")}</td>
                  <td className="mono cell-strong">$ {(Number(r.litros) * Number(r.precioLitro)).toLocaleString("es-AR")}</td>
                  <td className="mono">{r.km ? Number(r.km).toLocaleString("es-AR") : "—"}</td>
                  {canEdit && (
                    <td className="actions-cell">
                      <button className="icon-btn" onClick={() => setEditing(r)} aria-label="Editar"><Pencil size={15} /></button>
                      <button className="icon-btn icon-btn-danger" onClick={() => remove(r.id)} aria-label="Eliminar"><Trash2 size={15} /></button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing && (
        <Modal title={editing.id ? "Editar carga" : "Registrar carga"} onClose={() => setEditing(null)}>
          <CombustibleForm initial={editing} onSave={save} camiones={camiones} conductores={conductores} />
        </Modal>
      )}
    </div>
  );
}

function CombustibleForm({ initial, onSave, camiones, conductores }) {
  const [form, setForm] = useState(initial);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const total = (Number(form.litros) || 0) * (Number(form.precioLitro) || 0);
  return (
    <form className="form-grid" onSubmit={(e) => { e.preventDefault(); onSave(form); }}>
      <Field label="Unidad">
        <select required value={form.camionId} onChange={set("camionId")}>
          {camiones.map((c) => <option key={c.id} value={c.id}>{c.patente} — {c.marca} {c.modelo}</option>)}
        </select>
      </Field>
      <Field label="Conductor">
        <select value={form.conductorId} onChange={set("conductorId")}>
          <option value="">Sin asignar</option>
          {conductores.map((d) => <option key={d.id} value={d.id}>{d.nombre}</option>)}
        </select>
      </Field>
      <Field label="Fecha"><input type="date" required value={form.fecha} onChange={set("fecha")} /></Field>
      <Field label="Estación de servicio"><input value={form.estacion} onChange={set("estacion")} placeholder="Ej: YPF Ruta 9" /></Field>
      <Field label="Litros cargados"><input type="number" step="0.01" required value={form.litros} onChange={set("litros")} placeholder="300" /></Field>
      <Field label="Precio por litro ($)"><input type="number" step="0.01" required value={form.precioLitro} onChange={set("precioLitro")} placeholder="1180" /></Field>
      <Field label="Km (odómetro)"><input type="number" value={form.km} onChange={set("km")} placeholder="150000" /></Field>
      <Field label="¿Tanque lleno?">
        <select value={form.tanqueLleno ? "si" : "no"} onChange={(e) => setForm({ ...form, tanqueLleno: e.target.value === "si" })}>
          <option value="si">Sí (tanque lleno)</option>
          <option value="no">No (carga parcial)</option>
        </select>
      </Field>
      {total > 0 && (
        <p className="form-total-hint">Total de la carga: <strong>$ {total.toLocaleString("es-AR")}</strong></p>
      )}
      <div className="form-actions">
        <button type="submit" className="btn btn-primary">Guardar</button>
      </div>
    </form>
  );
}

// ---------- Multas ----------
function MultaPill({ estado }) {
  const meta = MULTA_ESTADO_META[estado] || MULTA_ESTADO_META["Pendiente"];
  return (
    <span className="status-pill" style={{ color: meta.color, background: meta.bg, borderColor: meta.color }}>
      <span className="status-dot" style={{ background: meta.color }} />
      {estado}
    </span>
  );
}

function Multas({ multas, setMultas, camiones, conductores, canEdit }) {
  const [editing, setEditing] = useState(null);
  const [estadoFiltro, setEstadoFiltro] = useState("todos");

  const blank = {
    camionId: camiones[0]?.id || "", conductorId: conductores[0]?.id || "", fecha: todayISO(),
    infraccion: "", monto: "", vencimientoPago: "", estado: "Pendiente", acta: "",
  };

  const save = (data) => {
    const payload = { ...data, monto: data.monto !== "" ? Number(data.monto) : "" };
    if (data.id) {
      setMultas((prev) => prev.map((r) => (r.id === data.id ? payload : r)));
    } else {
      setMultas((prev) => [...prev, { ...payload, id: "m" + Date.now() }]);
    }
    setEditing(null);
  };
  const remove = (id) => setMultas((prev) => prev.filter((r) => r.id !== id));

  const label = (list, id, field) => {
    const item = list.find((x) => x.id === id);
    return item ? item[field] : "—";
  };

  const filtered = useMemo(() => {
    return multas
      .filter((r) => estadoFiltro === "todos" || r.estado === estadoFiltro)
      .sort((a, b) => b.fecha.localeCompare(a.fecha));
  }, [multas, estadoFiltro]);

  const pendientes = multas.filter((r) => r.estado === "Pendiente");
  const totalPendiente = pendientes.reduce((acc, r) => acc + (Number(r.monto) || 0), 0);
  const totalGeneral = multas.reduce((acc, r) => acc + (Number(r.monto) || 0), 0);

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <p className="page-eyebrow">Infracciones</p>
          <h2 className="page-title">Multas</h2>
        </div>
        {canEdit && (
          <button className="btn btn-primary" onClick={() => setEditing(blank)} disabled={!camiones.length}>
            <Plus size={16} /> Registrar multa
          </button>
        )}
      </header>

      <div className="kpi-grid">
        <div className="kpi-card kpi-danger">
          <AlertTriangle size={20} />
          <p className="kpi-value">{pendientes.length}</p>
          <p className="kpi-label">Pendientes de pago</p>
          <p className="kpi-sub">$ {totalPendiente.toLocaleString("es-AR")}</p>
        </div>
        <div className="kpi-card">
          <CheckCircle2 size={20} />
          <p className="kpi-value">{multas.filter((r) => r.estado === "Pagada").length}</p>
          <p className="kpi-label">Pagadas</p>
          <p className="kpi-sub">al día</p>
        </div>
        <div className="kpi-card">
          <ScrollText size={20} />
          <p className="kpi-value">{multas.length}</p>
          <p className="kpi-label">Total registradas</p>
          <p className="kpi-sub">$ {totalGeneral.toLocaleString("es-AR")} acumulado</p>
        </div>
      </div>

      <div className="filter-bar">
        <Field label="Estado">
          <select value={estadoFiltro} onChange={(e) => setEstadoFiltro(e.target.value)}>
            <option value="todos">Todos los estados</option>
            {MULTA_ESTADOS.map((e) => <option key={e} value={e}>{e}</option>)}
          </select>
        </Field>
      </div>

      {filtered.length === 0 ? (
        <EmptyState icon={ScrollText} title="Sin multas" hint="No hay infracciones para el filtro seleccionado." />
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Fecha</th><th>Acta</th><th>Unidad</th><th>Conductor</th><th>Infracción</th><th>Monto</th><th>Vence pago</th><th>Estado</th>
                {canEdit && <th aria-label="Acciones" />}
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => (
                <tr key={r.id}>
                  <td className="mono">{formatDate(r.fecha)}</td>
                  <td className="mono">{r.acta || "—"}</td>
                  <td className="mono">{label(camiones, r.camionId, "patente")}</td>
                  <td>{label(conductores, r.conductorId, "nombre")}</td>
                  <td className="rep-desc">{r.infraccion}</td>
                  <td className="mono cell-strong">$ {Number(r.monto || 0).toLocaleString("es-AR")}</td>
                  <td className="mono">{r.vencimientoPago ? formatDate(r.vencimientoPago) : "—"}</td>
                  <td><MultaPill estado={r.estado} /></td>
                  {canEdit && (
                    <td className="actions-cell">
                      <button className="icon-btn" onClick={() => setEditing(r)} aria-label="Editar"><Pencil size={15} /></button>
                      <button className="icon-btn icon-btn-danger" onClick={() => remove(r.id)} aria-label="Eliminar"><Trash2 size={15} /></button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing && (
        <Modal title={editing.id ? "Editar multa" : "Registrar multa"} onClose={() => setEditing(null)}>
          <MultaForm initial={editing} onSave={save} camiones={camiones} conductores={conductores} />
        </Modal>
      )}
    </div>
  );
}

function MultaForm({ initial, onSave, camiones, conductores }) {
  const [form, setForm] = useState(initial);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  return (
    <form className="form-grid" onSubmit={(e) => { e.preventDefault(); onSave(form); }}>
      <Field label="Unidad">
        <select required value={form.camionId} onChange={set("camionId")}>
          {camiones.map((c) => <option key={c.id} value={c.id}>{c.patente} — {c.marca} {c.modelo}</option>)}
        </select>
      </Field>
      <Field label="Conductor">
        <select value={form.conductorId} onChange={set("conductorId")}>
          <option value="">Sin asignar</option>
          {conductores.map((d) => <option key={d.id} value={d.id}>{d.nombre}</option>)}
        </select>
      </Field>
      <Field label="Fecha de la infracción"><input type="date" required value={form.fecha} onChange={set("fecha")} /></Field>
      <Field label="Nº de acta"><input value={form.acta} onChange={set("acta")} placeholder="A-2026-00000" /></Field>
      <Field label="Descripción de la infracción">
        <input required value={form.infraccion} onChange={set("infraccion")} placeholder="Ej: Exceso de velocidad" />
      </Field>
      <Field label="Monto ($)"><input type="number" required value={form.monto} onChange={set("monto")} placeholder="50000" /></Field>
      <Field label="Vencimiento de pago"><input type="date" value={form.vencimientoPago} onChange={set("vencimientoPago")} /></Field>
      <Field label="Estado">
        <select value={form.estado} onChange={set("estado")}>
          {MULTA_ESTADOS.map((e) => <option key={e} value={e}>{e}</option>)}
        </select>
      </Field>
      <div className="form-actions">
        <button type="submit" className="btn btn-primary">Guardar</button>
      </div>
    </form>
  );
}

// ---------- Neumáticos ----------
function NeumaticoPill({ estado }) {
  const meta = NEUMATICO_ESTADO_META[estado] || NEUMATICO_ESTADO_META["Usada"];
  return (
    <span className="status-pill" style={{ color: meta.color, background: meta.bg, borderColor: meta.color }}>
      <span className="status-dot" style={{ background: meta.color }} />
      {estado}
    </span>
  );
}

function Neumaticos({ neumaticos, setNeumaticos, rotaciones, setRotaciones, camiones, canEdit }) {
  const [editing, setEditing] = useState(null);
  const [rotando, setRotando] = useState(null); // neumático que se está rotando
  const [verHistorial, setVerHistorial] = useState(null);
  const [camionFiltro, setCamionFiltro] = useState("todas");

  const blank = {
    camionId: camiones[0]?.id || "", posicion: NEUMATICO_POSICIONES[0], marca: "", medida: "",
    estado: "Nueva", fechaColocacion: todayISO(), kmColocacion: "",
  };

  const save = (data) => {
    const payload = { ...data, kmColocacion: data.kmColocacion !== "" ? Number(data.kmColocacion) : "" };
    if (data.id) {
      setNeumaticos((prev) => prev.map((n) => (n.id === data.id ? payload : n)));
    } else {
      setNeumaticos((prev) => [...prev, { ...payload, id: "n" + Date.now() }]);
    }
    setEditing(null);
  };
  const remove = (id) => {
    setNeumaticos((prev) => prev.filter((n) => n.id !== id));
  };

  const guardarRotacion = (rot) => {
    // Registrar la rotación en el historial y mover el neumático a la nueva posición/unidad
    const nuevo = {
      ...rot,
      km: rot.km !== "" ? Number(rot.km) : "",
      id: "rot" + Date.now(),
    };
    setRotaciones((prev) => [...prev, nuevo]);
    setNeumaticos((prev) => prev.map((n) =>
      n.id === rot.neumaticoId ? { ...n, camionId: rot.camionIdDestino, posicion: rot.hasta } : n
    ));
    setRotando(null);
  };

  const camionLabel = (id) => {
    const c = camiones.find((c) => c.id === id);
    return c ? c.patente : "—";
  };

  const lista = neumaticos
    .filter((n) => camionFiltro === "todas" || n.camionId === camionFiltro)
    .sort((a, b) => NEUMATICO_POSICIONES.indexOf(a.posicion) - NEUMATICO_POSICIONES.indexOf(b.posicion));

  const aRecapar = neumaticos.filter((n) => n.estado === "A recapar").length;
  const historialDe = (neumaticoId) => rotaciones
    .filter((r) => r.neumaticoId === neumaticoId)
    .sort((a, b) => b.fecha.localeCompare(a.fecha));

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <p className="page-eyebrow">Cubiertas</p>
          <h2 className="page-title">Neumáticos</h2>
        </div>
        {canEdit && (
          <button className="btn btn-primary" onClick={() => setEditing(blank)} disabled={!camiones.length}>
            <Plus size={16} /> Agregar neumático
          </button>
        )}
      </header>

      <div className="kpi-grid">
        <div className="kpi-card">
          <CircleDot size={20} />
          <p className="kpi-value">{neumaticos.length}</p>
          <p className="kpi-label">Neumáticos registrados</p>
          <p className="kpi-sub">toda la flota</p>
        </div>
        <div className="kpi-card kpi-warning">
          <AlertTriangle size={20} />
          <p className="kpi-value">{aRecapar}</p>
          <p className="kpi-label">A recapar</p>
          <p className="kpi-sub">requieren atención</p>
        </div>
        <div className="kpi-card">
          <ChevronRight size={20} />
          <p className="kpi-value">{rotaciones.length}</p>
          <p className="kpi-label">Rotaciones</p>
          <p className="kpi-sub">historial total</p>
        </div>
      </div>

      <div className="filter-bar">
        <Field label="Unidad">
          <select value={camionFiltro} onChange={(e) => setCamionFiltro(e.target.value)}>
            <option value="todas">Todas las unidades</option>
            {camiones.map((c) => <option key={c.id} value={c.id}>{c.patente} — {c.marca} {c.modelo}</option>)}
          </select>
        </Field>
      </div>

      {lista.length === 0 ? (
        <EmptyState icon={CircleDot} title="Sin neumáticos" hint="Agrega el primer neumático para la unidad seleccionada." />
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Unidad</th><th>Posición</th><th>Marca</th><th>Medida</th><th>Estado</th><th>Colocación</th><th>Km</th>
                {canEdit && <th aria-label="Acciones" />}
              </tr>
            </thead>
            <tbody>
              {lista.map((n) => {
                const hist = historialDe(n.id);
                return (
                <tr key={n.id}>
                  <td className="mono">{camionLabel(n.camionId)}</td>
                  <td>{n.posicion}</td>
                  <td>{n.marca}</td>
                  <td className="mono">{n.medida}</td>
                  <td><NeumaticoPill estado={n.estado} /></td>
                  <td className="mono">{formatDate(n.fechaColocacion)}</td>
                  <td className="mono">{n.kmColocacion ? Number(n.kmColocacion).toLocaleString("es-AR") : "—"}</td>
                  {canEdit && (
                    <td className="actions-cell">
                      <button className="icon-btn" title="Rotar" onClick={() => setRotando(n)} aria-label="Rotar"><ChevronRight size={15} /></button>
                      {hist.length > 0 && (
                        <button className="icon-btn" title="Ver historial" onClick={() => setVerHistorial(n)} aria-label="Historial"><ScrollText size={15} /></button>
                      )}
                      <button className="icon-btn" onClick={() => setEditing(n)} aria-label="Editar"><Pencil size={15} /></button>
                      <button className="icon-btn icon-btn-danger" onClick={() => remove(n.id)} aria-label="Eliminar"><Trash2 size={15} /></button>
                    </td>
                  )}
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {editing && (
        <Modal title={editing.id ? "Editar neumático" : "Agregar neumático"} onClose={() => setEditing(null)}>
          <NeumaticoForm initial={editing} onSave={save} camiones={camiones} />
        </Modal>
      )}

      {rotando && (
        <Modal title="Registrar rotación" onClose={() => setRotando(null)}>
          <RotacionForm neumatico={rotando} camiones={camiones} onSave={guardarRotacion} />
        </Modal>
      )}

      {verHistorial && (
        <Modal title={`Historial de rotaciones — ${verHistorial.posicion}`} onClose={() => setVerHistorial(null)}>
          <div style={{ padding: 4 }}>
            {historialDe(verHistorial.id).length === 0 ? (
              <p style={{ color: "var(--text-dim)", fontSize: 13 }}>Sin rotaciones registradas.</p>
            ) : (
              <ul className="alert-list">
                {historialDe(verHistorial.id).map((r) => (
                  <li key={r.id} className="alert-row" style={{ borderLeftColor: "var(--accent)" }}>
                    <div>
                      <p className="alert-subject">{r.desde} <ChevronRight size={12} className="inline-icon" /> {r.hasta}</p>
                      <p className="alert-type">{formatDate(r.fecha)} · {r.km ? Number(r.km).toLocaleString("es-AR") + " km" : "sin km"}{r.nota ? ` · ${r.nota}` : ""}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}

function NeumaticoForm({ initial, onSave, camiones }) {
  const [form, setForm] = useState(initial);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const camionSel = camiones.find((c) => c.id === form.camionId);
  const posiciones = posicionesPara(camionSel);

  // Si cambia la unidad y la posición actual ya no existe para ese tipo, la reseteo
  const cambiarCamion = (e) => {
    const nuevoId = e.target.value;
    const nuevoCamion = camiones.find((c) => c.id === nuevoId);
    const nuevasPos = posicionesPara(nuevoCamion);
    setForm((f) => ({
      ...f,
      camionId: nuevoId,
      posicion: nuevasPos.includes(f.posicion) ? f.posicion : nuevasPos[0],
    }));
  };

  return (
    <form className="form-grid" onSubmit={(e) => { e.preventDefault(); onSave(form); }}>
      <Field label="Unidad">
        <select required value={form.camionId} onChange={cambiarCamion}>
          {camiones.map((c) => <option key={c.id} value={c.id}>{c.patente} — {c.marca} {c.modelo}{c.tipo === "Arrastre" ? " (arrastre)" : ""}</option>)}
        </select>
      </Field>
      <Field label="Posición">
        <select value={form.posicion} onChange={set("posicion")}>
          {posiciones.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
      </Field>
      <Field label="Marca"><input required value={form.marca} onChange={set("marca")} placeholder="Bridgestone" /></Field>
      <Field label="Medida"><input value={form.medida} onChange={set("medida")} placeholder="295/80 R22.5" /></Field>
      <Field label="Estado">
        <select value={form.estado} onChange={set("estado")}>
          {NEUMATICO_ESTADOS.map((e) => <option key={e} value={e}>{e}</option>)}
        </select>
      </Field>
      <Field label="Fecha de colocación"><input type="date" value={form.fechaColocacion} onChange={set("fechaColocacion")} /></Field>
      <Field label="Km de colocación"><input type="number" value={form.kmColocacion} onChange={set("kmColocacion")} placeholder="150000" /></Field>
      <div className="form-actions">
        <button type="submit" className="btn btn-primary">Guardar</button>
      </div>
    </form>
  );
}

function RotacionForm({ neumatico, camiones, onSave }) {
  const [form, setForm] = useState({
    neumaticoId: neumatico.id,
    fecha: todayISO(),
    km: "",
    desde: neumatico.posicion,
    camionIdDestino: neumatico.camionId,
    hasta: neumatico.posicion,
    nota: "",
  });
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const camionDestino = camiones.find((c) => c.id === form.camionIdDestino);
  const posiciones = posicionesPara(camionDestino);

  const cambiarDestino = (e) => {
    const nuevoId = e.target.value;
    const nuevoCamion = camiones.find((c) => c.id === nuevoId);
    const nuevasPos = posicionesPara(nuevoCamion);
    setForm((f) => ({
      ...f,
      camionIdDestino: nuevoId,
      hasta: nuevasPos.includes(f.hasta) ? f.hasta : nuevasPos[0],
    }));
  };

  return (
    <form className="form-grid" onSubmit={(e) => { e.preventDefault(); onSave(form); }}>
      <p className="form-section-title">Posición actual: {neumatico.posicion}</p>
      <Field label="Fecha de la rotación"><input type="date" required value={form.fecha} onChange={set("fecha")} /></Field>
      <Field label="Km al momento"><input type="number" value={form.km} onChange={set("km")} placeholder="150000" /></Field>
      <Field label="Mover a unidad">
        <select value={form.camionIdDestino} onChange={cambiarDestino}>
          {camiones.map((c) => <option key={c.id} value={c.id}>{c.patente} — {c.marca} {c.modelo}{c.tipo === "Arrastre" ? " (arrastre)" : ""}</option>)}
        </select>
      </Field>
      <Field label="Nueva posición">
        <select value={form.hasta} onChange={set("hasta")}>
          {posiciones.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
      </Field>
      <Field label="Nota (opcional)"><input value={form.nota} onChange={set("nota")} placeholder="Ej: Rotación por desgaste" /></Field>
      <div className="form-actions">
        <button type="submit" className="btn btn-primary">Registrar rotación</button>
      </div>
    </form>
  );
}

// ---------- Datos de la empresa ----------
function EmpresaConfig({ empresa, guardarEmpresa }) {
  const [valor, setValor] = useState(empresa.razonSocial || "");
  const [guardado, setGuardado] = useState(false);

  // Sincronizar cuando llega el dato de la base
  useEffect(() => { setValor(empresa.razonSocial || ""); }, [empresa.razonSocial]);

  const submit = async (e) => {
    e.preventDefault();
    const ok = await guardarEmpresa({ razonSocial: valor.trim() });
    if (ok) {
      setGuardado(true);
      setTimeout(() => setGuardado(false), 2500);
    }
  };

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <p className="page-eyebrow">Configuración</p>
          <h2 className="page-title">Datos de la empresa</h2>
        </div>
      </header>

      <section className="panel" style={{ maxWidth: 560 }}>
        <div className="panel-header">
          <h3>Razón social</h3>
          <span className="panel-sub">Aparece en el encabezado de la planilla de km impresa</span>
        </div>
        <form onSubmit={submit} style={{ padding: 20, display: "flex", flexDirection: "column", gap: 14 }}>
          <Field label="Nombre de la empresa / Empleador">
            <input
              value={valor}
              onChange={(e) => setValor(e.target.value)}
              placeholder="Ej: Transporte San Martín S.R.L."
            />
          </Field>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <button type="submit" className="btn btn-primary">Guardar cambios</button>
            {guardado && (
              <span style={{ color: "var(--ok)", fontSize: 13, display: "flex", alignItems: "center", gap: 6 }}>
                <CheckCircle2 size={15} /> Guardado
              </span>
            )}
          </div>
        </form>
      </section>
    </div>
  );
}

// ---------- Usuarios y permisos ----------
const PERMISO_OPTS = [
  { value: "ninguno", label: "Sin acceso" },
  { value: "ver", label: "Solo ver" },
  { value: "editar", label: "Ver y editar" },
];

function Usuarios({ users, setUsers, currentUser }) {
  const [editing, setEditing] = useState(null);
  const blank = {
    usuario: "", clave: "", nombre: "", role: "custom",
    permisos: { dashboard: "ver", flota: "ninguno", reparaciones: "ninguno", neumaticos: "ninguno", combustible: "ninguno", multas: "ninguno", conductores: "ninguno", vencimientos: "ninguno", km: "ninguno", usuarios: "ninguno" },
  };

  const save = (data) => {
    if (data.id) {
      setUsers((prev) => prev.map((u) => (u.id === data.id ? data : u)));
    } else {
      setUsers((prev) => [...prev, { ...data, id: "u" + Date.now() }]);
    }
    setEditing(null);
  };
  const remove = (id) => {
    if (id === currentUser.id) return;
    setUsers((prev) => prev.filter((u) => u.id !== id));
  };

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <p className="page-eyebrow">Acceso al sistema</p>
          <h2 className="page-title">Usuarios y permisos</h2>
        </div>
        <button className="btn btn-primary" onClick={() => setEditing(blank)}>
          <Plus size={16} /> Crear usuario
        </button>
      </header>

      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr><th>Nombre</th><th>Usuario</th><th>Rol</th><th>Permisos por sección</th><th aria-label="Acciones" /></tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td>{u.nombre}</td>
                <td className="mono">{u.usuario}</td>
                <td><span className={`tag ${u.role === "admin" ? "tag-ok" : "tag-neutral"}`}>{u.role === "admin" ? "Administrador" : "Personalizado"}</span></td>
                <td>
                  <div className="perm-chips">
                    {SECTIONS.filter((s) => s !== "usuarios" && s !== "empresa").map((s) => (
                      u.permisos[s] !== "ninguno" && (
                        <span key={s} className={`perm-chip perm-${u.permisos[s]}`}>
                          {SECTION_LABELS[s]}: {u.permisos[s] === "editar" ? "editar" : "ver"}
                        </span>
                      )
                    ))}
                  </div>
                </td>
                <td className="actions-cell">
                  <button className="icon-btn" onClick={() => setEditing(u)} aria-label="Editar"><Pencil size={15} /></button>
                  {u.id !== currentUser.id && (
                    <button className="icon-btn icon-btn-danger" onClick={() => remove(u.id)} aria-label="Eliminar"><Trash2 size={15} /></button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editing && (
        <Modal title={editing.id ? "Editar usuario" : "Crear usuario"} onClose={() => setEditing(null)}>
          <UsuarioForm initial={editing} onSave={save} />
        </Modal>
      )}
    </div>
  );
}

function UsuarioForm({ initial, onSave }) {
  const [form, setForm] = useState(initial);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const setPermiso = (section, value) =>
    setForm((f) => ({ ...f, permisos: { ...f.permisos, [section]: value } }));

  return (
    <form className="form-grid" onSubmit={(e) => { e.preventDefault(); onSave(form); }}>
      <Field label="Nombre completo"><input required value={form.nombre} onChange={set("nombre")} placeholder="Nombre y apellido" /></Field>
      <Field label="Nombre de usuario"><input required value={form.usuario} onChange={set("usuario")} placeholder="usuario" /></Field>
      <Field label="Contraseña"><input required value={form.clave} onChange={set("clave")} placeholder="••••••" /></Field>
      <Field label="Tipo de cuenta">
        <select value={form.role} onChange={set("role")}>
          <option value="custom">Permisos personalizados</option>
          <option value="admin">Administrador (acceso total)</option>
        </select>
      </Field>

      {form.role !== "admin" && (
        <div className="permiso-grid">
          <p className="field-label permiso-title">Permisos por sección</p>
          {SECTIONS.filter((s) => s !== "usuarios" && s !== "empresa").map((s) => (
            <div className="permiso-row" key={s}>
              <span>{SECTION_LABELS[s]}</span>
              <div className="permiso-options">
                {PERMISO_OPTS.map((opt) => (
                  <button
                    type="button"
                    key={opt.value}
                    className={`permiso-btn ${form.permisos[s] === opt.value ? "active" : ""}`}
                    onClick={() => setPermiso(s, opt.value)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="form-actions">
        <button type="submit" className="btn btn-primary">Guardar</button>
      </div>
    </form>
  );
}

// ---------- App Shell ----------
export default function App() {
  const [users, setUsers] = useSupabaseTable("usuarios");
  const [currentUser, setCurrentUser] = useState(null);
  const [camiones, setCamiones] = useSupabaseTable("camiones");
  const [conductores, setConductores] = useSupabaseTable("conductores");
  const [km, setKm] = useSupabaseTable("viajes");
  const [reparaciones, setReparaciones] = useSupabaseTable("reparaciones");
  const [neumaticos, setNeumaticos] = useSupabaseTable("neumaticos");
  const [rotaciones, setRotaciones] = useSupabaseTable("rotaciones");
  const [combustible, setCombustible] = useSupabaseTable("combustible");
  const [multas, setMultas] = useSupabaseTable("multas");
  const [section, setSection] = useState("dashboard");
  const [navOpen, setNavOpen] = useState(false);
  const [empresa, guardarEmpresa] = useEmpresaConfig();

  if (!currentUser) {
    return <AppStyles wrap><Login users={users} onLogin={(u) => { setCurrentUser(u); setSection("dashboard"); }} /></AppStyles>;
  }

  // Keep currentUser permissions fresh if edited by admin
  const liveUser = users.find((u) => u.id === currentUser.id) || currentUser;
  const permFor = (s) => (liveUser.role === "admin" ? "editar" : liveUser.permisos[s] || "ninguno");

  const soloAdmin = ["usuarios", "empresa"];
  const visibleSections = SECTIONS.filter((s) => {
    if (soloAdmin.includes(s)) return liveUser.role === "admin";
    return permFor(s) !== "ninguno";
  });
  if (!visibleSections.includes(section)) {
    if (visibleSections.length) setSection(visibleSections[0]);
  }

  const canEdit = (s) => permFor(s) === "editar";

  let content = null;
  switch (section) {
    case "dashboard":
      content = <Dashboard camiones={camiones} conductores={conductores} km={km} />;
      break;
    case "flota":
      content = <Flota camiones={camiones} setCamiones={setCamiones} canEdit={canEdit("flota")} />;
      break;
    case "reparaciones":
      content = <Reparaciones reparaciones={reparaciones} setReparaciones={setReparaciones} camiones={camiones} canEdit={canEdit("reparaciones")} />;
      break;
    case "neumaticos":
      content = <Neumaticos neumaticos={neumaticos} setNeumaticos={setNeumaticos} rotaciones={rotaciones} setRotaciones={setRotaciones} camiones={camiones} canEdit={canEdit("neumaticos")} />;
      break;
    case "combustible":
      content = <Combustible combustible={combustible} setCombustible={setCombustible} camiones={camiones} conductores={conductores} canEdit={canEdit("combustible")} />;
      break;
    case "multas":
      content = <Multas multas={multas} setMultas={setMultas} camiones={camiones} conductores={conductores} canEdit={canEdit("multas")} />;
      break;
    case "conductores":
      content = <Conductores conductores={conductores} setConductores={setConductores} camiones={camiones} canEdit={canEdit("conductores")} />;
      break;
    case "vencimientos":
      content = <Vencimientos camiones={camiones} conductores={conductores} />;
      break;
    case "km":
      content = <PlanillaKm km={km} setKm={setKm} camiones={camiones} conductores={conductores} canEdit={canEdit("km")} empresa={empresa} />;
      break;
    case "usuarios":
      content = <Usuarios users={users} setUsers={setUsers} currentUser={liveUser} />;
      break;
    case "empresa":
      content = <EmpresaConfig empresa={empresa} guardarEmpresa={guardarEmpresa} />;
      break;
    default:
      content = null;
  }

  return (
    <AppStyles wrap>
      <div className={`app-shell ${navOpen ? "nav-open" : ""}`}>
        <aside className="sidebar">
          <div className="sidebar-brand">
            <div className="brand-mark"><Truck size={20} /></div>
            <div>
              <p className="brand-eyebrow">Panel operativo</p>
              <p className="brand-title-sm">Control de Flota</p>
            </div>
          </div>
          <nav className="sidebar-nav">
            {visibleSections.map((s) => {
              const Icon = NAV_ICONS[s];
              return (
                <button
                  key={s}
                  className={`nav-item ${section === s ? "active" : ""}`}
                  onClick={() => { setSection(s); setNavOpen(false); }}
                >
                  <Icon size={18} />
                  <span>{SECTION_LABELS[s]}</span>
                </button>
              );
            })}
          </nav>
          <div className="sidebar-footer">
            <div className="user-chip">
              <div className="user-avatar">{liveUser.nombre.charAt(0)}</div>
              <div>
                <p className="user-name">{liveUser.nombre}</p>
                <p className="user-role">{liveUser.role === "admin" ? "Administrador" : "Acceso personalizado"}</p>
              </div>
            </div>
            <button className="btn btn-ghost btn-block" onClick={() => setCurrentUser(null)}>
              <LogOut size={16} /> Cerrar sesión
            </button>
          </div>
        </aside>

        <div className="main-col">
          <header className="topbar">
            <button className="icon-btn nav-toggle" onClick={() => setNavOpen((v) => !v)} aria-label="Menú">
              <LayoutDashboard size={18} />
            </button>
            <p className="topbar-title">{SECTION_LABELS[section]}</p>
          </header>
          <main className="main-content">{content}</main>
        </div>
      </div>
    </AppStyles>
  );
}

// ---------- Styles ----------
function AppStyles({ children, wrap }) {
  return (
    <>
      <style>{CSS}</style>
      {wrap ? <div className="root-wrap">{children}</div> : children}
    </>
  );
}

const CSS = `
@import url('https://fonts.googleapis.com/css2?family=Oswald:wght@400;500;600;700&family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500;600&display=swap');

:root {
  --bg: #0F1419;
  --panel: #1A2129;
  --panel-2: #20282F;
  --border: #2A323C;
  --text: #E8EAED;
  --text-dim: #9AA5B1;
  --accent: #F5A623;
  --danger: #E5484D;
  --ok: #3FB950;
}

* { box-sizing: border-box; }

.root-wrap {
  font-family: 'Inter', sans-serif;
  background: var(--bg);
  color: var(--text);
  min-height: 100vh;
  width: 100%;
}

.mono { font-family: 'JetBrains Mono', monospace; }

/* ---------- Login ---------- */
.login-screen {
  min-height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: radial-gradient(circle at 20% 20%, #1a2129 0%, #0F1419 60%);
}
.login-card {
  width: 100%;
  max-width: 380px;
  background: var(--panel);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 32px;
}
.login-brand { display: flex; align-items: center; gap: 14px; margin-bottom: 28px; }
.brand-mark {
  width: 44px; height: 44px; border-radius: 8px;
  background: var(--accent); color: #1a1208;
  display: flex; align-items: center; justify-content: center;
  flex-shrink: 0;
}
.brand-eyebrow {
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px; letter-spacing: 0.12em; text-transform: uppercase;
  color: var(--text-dim); margin: 0 0 2px;
}
.brand-title { font-family: 'Oswald', sans-serif; font-size: 22px; font-weight: 600; margin: 0; letter-spacing: 0.01em; }
.brand-title-sm { font-family: 'Oswald', sans-serif; font-size: 15px; font-weight: 600; margin: 0; }
.login-form { display: flex; flex-direction: column; gap: 14px; }
.form-error { color: var(--danger); font-size: 13px; margin: 0; }
.login-hint {
  margin-top: 24px; padding-top: 20px; border-top: 1px solid var(--border);
  font-size: 12px; color: var(--text-dim);
}
.login-hint p { margin: 0 0 8px; font-family: 'JetBrains Mono', monospace; letter-spacing: 0.08em; text-transform: uppercase; font-size: 10px; }
.login-hint ul { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 4px; }
.login-hint li span { font-family: 'JetBrains Mono', monospace; color: var(--text); }

/* ---------- Form atoms ---------- */
.field { display: flex; flex-direction: column; gap: 6px; }
.field-label { font-size: 12px; color: var(--text-dim); font-weight: 500; }
input, select {
  background: var(--panel-2);
  border: 1px solid var(--border);
  color: var(--text);
  border-radius: 7px;
  padding: 9px 11px;
  font-size: 14px;
  font-family: 'Inter', sans-serif;
  outline: none;
  width: 100%;
}
input:focus, select:focus, button:focus-visible {
  border-color: var(--accent);
  box-shadow: 0 0 0 2px rgba(245,166,35,0.18);
}
input[type="date"] { font-family: 'JetBrains Mono', monospace; }

.btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 8px;
  border-radius: 7px; border: 1px solid transparent;
  padding: 9px 16px; font-size: 14px; font-weight: 500;
  cursor: pointer; font-family: 'Inter', sans-serif;
  transition: filter 0.15s ease;
}
.btn-primary { background: var(--accent); color: #1a1208; }
.btn-primary:hover { filter: brightness(1.08); }
.btn-ghost { background: transparent; color: var(--text-dim); border-color: var(--border); }
.btn-ghost:hover { color: var(--text); border-color: var(--text-dim); }
.btn-block { width: 100%; }
.btn:disabled { opacity: 0.5; cursor: not-allowed; }

.icon-btn {
  background: transparent; border: 1px solid transparent; color: var(--text-dim);
  border-radius: 6px; padding: 6px; cursor: pointer; display: inline-flex;
}
.icon-btn:hover { color: var(--text); background: var(--panel-2); }
.icon-btn-danger:hover { color: var(--danger); }

/* ---------- App shell ---------- */
.app-shell { display: flex; min-height: 100vh; }
.sidebar {
  width: 240px; flex-shrink: 0;
  background: var(--panel);
  border-right: 1px solid var(--border);
  display: flex; flex-direction: column;
  padding: 20px 14px;
  position: sticky; top: 0; height: 100vh;
}
.sidebar-brand { display: flex; align-items: center; gap: 12px; padding: 0 8px 20px; border-bottom: 1px solid var(--border); margin-bottom: 14px; }
.sidebar-nav { display: flex; flex-direction: column; gap: 2px; flex: 1; }
.nav-item {
  display: flex; align-items: center; gap: 12px;
  padding: 10px 12px; border-radius: 7px;
  background: transparent; border: none; color: var(--text-dim);
  font-size: 14px; font-weight: 500; cursor: pointer;
  font-family: 'Inter', sans-serif; text-align: left;
}
.nav-item:hover { color: var(--text); background: var(--panel-2); }
.nav-item.active { color: var(--accent); background: rgba(245,166,35,0.10); }
.sidebar-footer { border-top: 1px solid var(--border); padding-top: 14px; display: flex; flex-direction: column; gap: 10px; }
.user-chip { display: flex; align-items: center; gap: 10px; padding: 0 8px; }
.user-avatar {
  width: 32px; height: 32px; border-radius: 50%;
  background: var(--panel-2); border: 1px solid var(--border);
  display: flex; align-items: center; justify-content: center;
  font-family: 'Oswald', sans-serif; font-weight: 600; color: var(--accent);
  flex-shrink: 0;
}
.user-name { font-size: 13px; font-weight: 500; margin: 0; line-height: 1.3; }
.user-role { font-size: 11px; color: var(--text-dim); margin: 0; }

.main-col { flex: 1; display: flex; flex-direction: column; min-width: 0; }
.topbar {
  display: none;
  align-items: center; gap: 12px;
  padding: 14px 16px;
  padding-top: calc(14px + env(safe-area-inset-top, 0px));
  border-bottom: 1px solid var(--border);
  background: var(--panel);
  position: sticky; top: 0; z-index: 30;
}
.topbar-title { font-family: 'Oswald', sans-serif; font-weight: 600; font-size: 16px; margin: 0; }
.main-content { flex: 1; padding: 28px; max-width: 1200px; width: 100%; }

/* ---------- Page header / KPIs ---------- */
.page-header { display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; margin-bottom: 24px; flex-wrap: wrap; }
.page-eyebrow {
  font-family: 'JetBrains Mono', monospace; font-size: 11px; letter-spacing: 0.12em;
  text-transform: uppercase; color: var(--accent); margin: 0 0 4px;
}
.page-title { font-family: 'Oswald', sans-serif; font-size: 28px; font-weight: 600; margin: 0; }

.kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 12px; margin-bottom: 28px; }
.kpi-grid-compact { grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); margin-bottom: 20px; }
.kpi-card {
  background: var(--panel); border: 1px solid var(--border); border-radius: 10px;
  padding: 16px; display: flex; flex-direction: column; gap: 4px;
  color: var(--text-dim);
}
.kpi-card svg { color: var(--accent); margin-bottom: 4px; }
.kpi-value { font-family: 'Oswald', sans-serif; font-size: 26px; font-weight: 600; color: var(--text); margin: 0; }
.kpi-label { font-size: 13px; font-weight: 500; color: var(--text); margin: 0; }
.kpi-sub { font-size: 11px; margin: 0; }
.kpi-warning svg, .kpi-warning .kpi-value { color: var(--accent); }
.kpi-danger svg, .kpi-danger .kpi-value { color: var(--danger); }

/* ---------- Panel / alerts ---------- */
.panel { background: var(--panel); border: 1px solid var(--border); border-radius: 10px; overflow: hidden; }
.panel-header { padding: 16px 20px; border-bottom: 1px solid var(--border); }
.panel-header h3 { font-family: 'Oswald', sans-serif; font-size: 16px; margin: 0 0 2px; font-weight: 600; }
.panel-sub { font-size: 12px; color: var(--text-dim); }
.alert-list { list-style: none; margin: 0; padding: 0; }
.alert-row {
  display: flex; align-items: center; justify-content: space-between;
  padding: 12px 20px; border-left: 3px solid; border-bottom: 1px solid var(--border);
}
.alert-row:last-child { border-bottom: none; }
.alert-subject { margin: 0; font-weight: 500; font-size: 14px; }
.alert-type { margin: 2px 0 0; font-size: 12px; color: var(--text-dim); }

/* ---------- Status pill ---------- */
.status-pill {
  display: inline-flex; align-items: center; gap: 6px;
  border: 1px solid; border-radius: 100px;
  padding: 3px 10px; font-size: 12px; font-weight: 500;
  white-space: nowrap;
}
.status-dot { width: 7px; height: 7px; border-radius: 50%; display: inline-block; }
.legend-row { display: flex; gap: 16px; margin-bottom: 16px; flex-wrap: wrap; }
.legend-item { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--text-dim); }

/* ---------- Table ---------- */
.table-wrap { background: var(--panel); border: 1px solid var(--border); border-radius: 10px; overflow-x: auto; }
.data-table { width: 100%; border-collapse: collapse; font-size: 13.5px; min-width: 600px; }
.data-table th {
  text-align: left; padding: 12px 16px; font-weight: 500;
  color: var(--text-dim); font-size: 11px; letter-spacing: 0.06em; text-transform: uppercase;
  border-bottom: 1px solid var(--border); white-space: nowrap;
}
.data-table td { padding: 12px 16px; border-bottom: 1px solid var(--border); vertical-align: middle; }
.data-table tr:last-child td { border-bottom: none; }
.cell-date { color: var(--text-dim); margin-left: 6px; font-size: 12px; }
.cell-strong { font-weight: 600; color: var(--accent); }
.row-flagged { border-left: 3px solid; }
.actions-cell { display: flex; gap: 4px; white-space: nowrap; }
.inline-icon { vertical-align: middle; color: var(--text-dim); }

.tag { font-size: 12px; padding: 3px 9px; border-radius: 100px; font-weight: 500; }
.tag-ok { background: rgba(63,185,80,0.12); color: var(--ok); }
.tag-neutral { background: var(--panel-2); color: var(--text-dim); }
.tag-tractora { background: rgba(88,166,255,0.14); color: #58A6FF; }
.tag-arrastre { background: rgba(245,166,35,0.14); color: var(--accent); }

/* ---------- Modal ---------- */
.modal-overlay {
  position: fixed; inset: 0; background: rgba(8,11,14,0.65);
  display: flex; align-items: center; justify-content: center; z-index: 50; padding: 16px;
}
.modal { background: var(--panel); border: 1px solid var(--border); border-radius: 12px; width: 100%; max-width: 560px; max-height: 90vh; overflow-y: auto; }
.modal-header { display: flex; justify-content: space-between; align-items: center; padding: 18px 20px; border-bottom: 1px solid var(--border); }
.modal-header h3 { font-family: 'Oswald', sans-serif; font-size: 17px; margin: 0; font-weight: 600; }
.modal-body { padding: 20px; }
.form-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
.form-actions { grid-column: 1 / -1; display: flex; justify-content: flex-end; margin-top: 6px; }
.form-section-title {
  grid-column: 1 / -1; margin: 6px 0 -4px;
  font-family: 'JetBrains Mono', monospace; font-size: 11px; letter-spacing: 0.1em;
  text-transform: uppercase; color: var(--accent); border-top: 1px solid var(--border); padding-top: 12px;
}
.form-section-title:first-of-type { border-top: none; padding-top: 0; margin-top: 0; }
.form-total-hint {
  grid-column: 1 / -1; margin: 0; font-size: 13px; color: var(--text-dim);
  background: var(--panel-2); border: 1px solid var(--border); border-radius: 7px; padding: 8px 12px;
}
.form-total-hint strong { color: var(--accent); font-family: 'JetBrains Mono', monospace; }

@media (max-width: 520px) {
  .form-grid { grid-template-columns: 1fr; }
}

/* ---------- Empty state ---------- */
.empty-state {
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  text-align: center; padding: 48px 20px; color: var(--text-dim);
  background: var(--panel); border: 1px dashed var(--border); border-radius: 10px;
}
.empty-state svg { color: var(--accent); margin-bottom: 10px; }
.empty-title { font-weight: 600; color: var(--text); margin: 0 0 4px; font-size: 14px; }
.empty-hint { font-size: 12px; margin: 0; }

/* ---------- Permissions form ---------- */
.permiso-grid { grid-column: 1 / -1; display: flex; flex-direction: column; gap: 10px; }
.permiso-title { margin: 4px 0 2px; }
.permiso-row {
  display: flex; align-items: center; justify-content: space-between;
  padding: 8px 12px; background: var(--panel-2); border: 1px solid var(--border); border-radius: 7px;
  flex-wrap: wrap; gap: 8px;
}
.permiso-row span:first-child { font-size: 13px; font-weight: 500; }
.permiso-options { display: flex; gap: 4px; }
.permiso-btn {
  font-size: 11px; padding: 5px 9px; border-radius: 100px;
  border: 1px solid var(--border); background: transparent; color: var(--text-dim);
  cursor: pointer; font-family: 'Inter', sans-serif;
}
.permiso-btn.active { background: var(--accent); color: #1a1208; border-color: var(--accent); font-weight: 500; }

.perm-chips { display: flex; gap: 6px; flex-wrap: wrap; }
.perm-chip { font-size: 11px; padding: 3px 8px; border-radius: 100px; background: var(--panel-2); color: var(--text-dim); border: 1px solid var(--border); }
.perm-chip.perm-editar { color: var(--accent); border-color: var(--accent); }

/* ---------- Responsive ---------- */
.nav-toggle { display: none; }
@media (max-width: 880px) {
  .sidebar {
    position: fixed; left: 0; top: 0; bottom: 0; z-index: 40;
    transform: translateX(-100%); transition: transform 0.2s ease;
    width: 240px;
    padding-top: calc(20px + env(safe-area-inset-top, 0px));
  }
  .app-shell.nav-open .sidebar { transform: translateX(0); }
  .topbar { display: flex; }
  .nav-toggle { display: inline-flex; }
  .main-content { padding: 18px; }
  .page-title { font-size: 22px; }
}

/* ---------- Reparaciones ---------- */
.rep-resumen { margin-bottom: 0; }
.rep-unit-list { list-style: none; margin: 0; padding: 0; }
.rep-unit-row {
  display: flex; align-items: center; justify-content: space-between;
  padding: 12px 20px; border-bottom: 1px solid var(--border); gap: 16px;
}
.rep-unit-row:last-child { border-bottom: none; }
.rep-unit-info { display: flex; align-items: center; gap: 10px; }
.rep-unit-info svg { color: var(--text-dim); flex-shrink: 0; }
.rep-unit-patente { font-family: 'JetBrains Mono', monospace; font-weight: 600; font-size: 14px; margin: 0; }
.rep-unit-modelo { font-size: 12px; color: var(--text-dim); margin: 2px 0 0; }
.rep-unit-cost { display: flex; align-items: center; gap: 12px; }
.rep-unit-total { font-family: 'Oswald', sans-serif; font-size: 18px; font-weight: 600; color: var(--accent); margin: 0; }
.rep-desc p { margin: 0; font-size: 13.5px; }
.rep-repuestos { color: var(--text-dim); font-size: 11.5px; margin-top: 3px !important; }

/* ---------- Filter bar (Planilla de Km y Reparaciones) ---------- */
.filter-bar {
  display: flex; align-items: flex-end; gap: 14px; flex-wrap: wrap;
  background: var(--panel); border: 1px solid var(--border); border-radius: 10px;
  padding: 14px 16px; margin-bottom: 20px;
}
.filter-bar .field { min-width: 130px; }
.filter-bar input, .filter-bar select { font-family: 'JetBrains Mono', monospace; }
.btn-print { margin-left: auto; }
@media (max-width: 600px) {
  .filter-bar { flex-direction: column; align-items: stretch; }
  .filter-bar .field { min-width: 0; }
  .btn-print { margin-left: 0; }
}

/* ---------- Printable sheet (Planilla de Contralor de Kilometraje) ---------- */
.print-screen {
  background: #0F1419;
  min-height: 100vh;
  padding: 24px;
  display: flex; flex-direction: column; gap: 24px; align-items: center;
}
.print-toolbar {
  width: 100%; max-width: 1400px;
  display: flex; justify-content: space-between; gap: 10px;
}
.print-sheet {
  background: #ffffff; color: #111317;
  width: 100%; max-width: 1400px;
  aspect-ratio: 1.414 / 1;
  padding: 32px 40px;
  border-radius: 6px;
  font-family: 'Inter', sans-serif;
  box-shadow: 0 8px 32px rgba(0,0,0,0.35);
}
@media (max-width: 900px) {
  .print-sheet { aspect-ratio: auto; padding: 20px; }
}
.print-header { text-align: center; border-bottom: 2px solid #111317; padding-bottom: 12px; margin-bottom: 14px; }
.print-eyebrow {
  font-family: 'JetBrains Mono', monospace; font-size: 10px; letter-spacing: 0.1em;
  text-transform: uppercase; color: #5b6470; margin: 0 0 4px;
}
.print-title { font-family: 'Oswald', sans-serif; font-size: 19px; font-weight: 600; margin: 0; letter-spacing: 0.01em; }
.print-meta {
  display: grid; grid-template-columns: 1fr 1fr; gap: 6px 24px;
  font-size: 12.5px; margin-bottom: 14px;
}
.print-meta-label { font-weight: 600; margin-right: 4px; }
.print-meta-period { grid-column: 1 / -1; }
.print-table { width: 100%; border-collapse: collapse; font-size: 11.5px; }
.print-table th, .print-table td {
  border: 1px solid #b8bcc2; padding: 6px 8px; text-align: left;
}
.print-table th {
  background: #eef0f3; font-size: 10px; text-transform: uppercase; letter-spacing: 0.05em;
  font-weight: 600;
}
.print-table td.mono, .print-table th.mono { font-family: 'JetBrains Mono', monospace; }
.print-table-oficial { font-size: 9.5px; table-layout: fixed; }
.print-table-oficial th, .print-table-oficial td { padding: 4px 5px; word-break: break-word; }
.print-table-oficial th { font-size: 8px; line-height: 1.25; }
.print-blank-row td { height: 24px; }
.print-total-label { text-align: right; font-weight: 600; font-size: 12px; }
.print-total-value { font-weight: 700; font-size: 13px; }
.print-note {
  font-size: 10.5px; color: #5b6470; margin: 14px 0 0; line-height: 1.5;
}
.print-signatures {
  display: flex; justify-content: space-between; gap: 40px;
  margin-top: 48px;
}
.print-sig { flex: 1; text-align: center; }
.print-sig-line { border-top: 1px solid #111317; margin-bottom: 6px; }
.print-sig p { margin: 0; font-size: 11px; color: #5b6470; }

@media print {
  .no-print { display: none !important; }
  .print-screen { background: #fff; padding: 0; gap: 0; }
  .print-sheet {
    box-shadow: none; max-width: none; width: 100%;
    aspect-ratio: auto; page-break-after: always; border-radius: 0;
  }
  .print-sheet:last-child { page-break-after: auto; }
  @page { size: landscape; margin: 10mm; }
}
`;

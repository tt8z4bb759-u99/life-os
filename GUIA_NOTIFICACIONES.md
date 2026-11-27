# Guía de Notificaciones Diarias vía Telegram (07:30 AM) — Personal Life OS

Personal Life OS compila cada mañana a las **07:30 AM** (o a la hora que elijas) tu resumen diario y lo envía directamente a tu **Telegram**:

- **Top 3 tareas prioritarias del día**
- **Rutinas programadas para hoy** (con tus rachas activas)
- **Mini-resumen financiero semanal (Lun–Dom, MXN)**: gastado, disponible hasta el domingo, ahorro semanal proyectado y consejo principal del Asesor Financiero

---

## Conecta Telegram en 3 pasos desde Mi Perfil

1. **Crea tu Bot y obtén el Token:**
   - Abre Telegram, busca **`@BotFather`** y envía `/newbot`.
   - Elige un nombre (ej. `Life OS Jaziel`) y un usuario terminado en `bot`.
   - Copia el **Token** que te entrega `@BotFather`, abre tu nuevo bot y pulsa **Iniciar**.

2. **Obtén tu `Chat ID`:**
   - Busca **`@userinfobot`** en Telegram y pulsa **Iniciar** (o envíale cualquier mensaje).
   - Copia el número que aparece junto a **`Id`** (ejemplo: `123456789`).

3. **Guarda y prueba dentro de Life OS:**
   - Entra a **Mi Perfil -> Notificaciones Telegram**.
   - Pega tu **Token del Bot** y tu **Chat ID**, elige tu hora diaria (por defecto **07:30**), activa el interruptor **Activar resumen diario automático** y haz clic en **Guardar configuración**.
   - Pulsa **Enviar mensaje de prueba** para recibir tu primer resumen al instante.

---

## Alternativa opcional: archivo `.env`

Si prefieres guardar las credenciales fuera de la base de datos SQLite, copia `.env.example` a `.env` y completa:

```env
PORT=8765
DAILY_NOTIFICATION_TIME=07:30
TELEGRAM_BOT_TOKEN=123456789:AAH...
TELEGRAM_CHAT_ID=123456789
```

> **Prioridad de credenciales:** Life OS busca primero las credenciales guardadas en **Mi Perfil** (SQLite) y, si están vacías, usa automáticamente las variables definidas en `.env`.

# Despliegue 24/7 en la Nube (Railway o Render + PostgreSQL/Supabase)

Con esta configuración puedes usar **Life OS** desde tu iPhone en cualquier lugar con tu Mac apagada y recibir tu resumen diario de **Telegram a las 07:30 AM (hora de México, `America/Mexico_City`)**.

---

## Opción A — Railway (Recomendada, 24/7 sin dormirse)

1. Sube la carpeta del proyecto a un repositorio **privado** de GitHub (el archivo `.gitignore` ya protege tu `.env` y tu SQLite local).
2. En [railway.app](https://railway.app): **New Project → Deploy from GitHub Repo** → selecciona tu repositorio (detectará automáticamente el `Dockerfile` y `railway.json`).
3. En el mismo proyecto haz clic en **+ New → Database → Add PostgreSQL**.
4. Abre tu servicio **Life OS → Variables** y agrega:
   - `DATABASE_URL` = `${{Postgres.DATABASE_URL}}` *(o la URL de tu proyecto de Supabase)*
   - `APP_PASSWORD` = tu PIN o contraseña personal *(ej. `2486` o una clave larga)*
   - `TELEGRAM_BOT_TOKEN` = tu token de `@BotFather`
   - `TELEGRAM_CHAT_ID` = tu Chat ID (`8592347896`)
   - `TZ` = `America/Mexico_City`
   - `DAILY_NOTIFICATION_TIME` = `07:30`
5. Ve a **Settings → Networking → Generate Domain** para obtener tu URL HTTPS (ej. `https://life-os-xxxx.up.railway.app`).
6. Abre esa URL HTTPS en **Safari en tu iPhone**, ingresa tu PIN una sola vez (la sesión queda guardada 90 días) y toca **Compartir → Agregar a pantalla de inicio**.

---

## Opción B — Render + Supabase (Gratis)

1. Crea una base PostgreSQL gratuita en [supabase.com](https://supabase.com) y copia su **Connection String (URI)** (modo Session Pooler o Direct con `?sslmode=require`).
2. En [render.com](https://render.com): **New → Blueprint** (detecta `render.yaml`) o **Web Service → Docker** conectado a tu repo de GitHub.
3. Configura las mismas variables de entorno (`DATABASE_URL`, `APP_PASSWORD`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `TZ=America/Mexico_City`, `DAILY_NOTIFICATION_TIME=07:30`).
4. *(Nota del plan gratuito de Render)*: el plan Free de Render suspende el servicio tras 15 min de inactividad; para que el aviso de las **07:30 AM** salga puntual, crea un ping gratuito a `https://tu-app.onrender.com/api/health` a las `07:25 AM` (hora de México) en [cron-job.org](https://cron-job.org), o usa Railway.

---

## Verificación rápida tras desplegar
- Abre `https://tu-url/api/health` y confirma `"db_engine": "postgresql"`, `"timezone": "America/Mexico_City"` y `"auth_required": true`.
- Inicia sesión con tu `APP_PASSWORD`, ve a **Mi Perfil** y pulsa **"Enviar mensaje de prueba"** para validar Telegram desde la nube.

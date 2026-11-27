FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    TZ=America/Mexico_City \
    APP_TIMEZONE=America/Mexico_City \
    HOST=0.0.0.0 \
    PORT=8765

# Instalar curl, certificados TLS y zona horaria de México
RUN apt-get update \
    && apt-get install -y --no-install-recommends curl ca-certificates tzdata \
    && ln -snf /usr/share/zoneinfo/America/Mexico_City /etc/localtime \
    && echo "America/Mexico_City" > /etc/timezone \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY server.py ./
COPY backend ./backend
COPY static ./static

RUN mkdir -p /app/data

EXPOSE 8765

CMD ["python3", "server.py"]

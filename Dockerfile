FROM public.ecr.aws/docker/library/node:22-bookworm-slim AS web
WORKDIR /web
COPY frontend/package.json frontend/pnpm-*.yaml ./
RUN npm install -g pnpm@10.28.2 && pnpm install --frozen-lockfile
COPY frontend/ ./
RUN pnpm build

FROM python:3.13-slim
WORKDIR /app
ENV DATA_DIR=/data PYTHONDONTWRITEBYTECODE=1
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt && mkdir /data && chown 10001:10001 /data
COPY skillhub/ skillhub/
COPY --from=web /web/dist frontend/dist
COPY LICENSE ./
USER 10001:10001
EXPOSE 8000
HEALTHCHECK --interval=15s --timeout=5s --start-period=5s CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/healthz')"]
CMD ["uvicorn", "skillhub.main:app", "--host", "0.0.0.0", "--port", "8000"]

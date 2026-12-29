// PostHog log export (OpenTelemetry OTLP) for the Express server.
//
// Only lines emitted through `posthogLog` are exported. The app's existing
// console.* output is NOT routed here. Config is read from the environment:
//   POSTHOG_PROJECT_TOKEN  public project token (phc_...)
//   POSTHOG_HOST           ingestion host, e.g. https://us.i.posthog.com
// If either is missing, or the OpenTelemetry packages are not installed, this
// module is a no-op and never prevents the server from booting.

let loggerProvider = null;
let logger = null;

const SERVICE_NAME = 'attech-web-server';

function initPosthogLogger() {
    const token = process.env.POSTHOG_PROJECT_TOKEN;
    const host = process.env.POSTHOG_HOST;

    if (!token || !host) {
        if (process.env.NODE_ENV !== 'production') {
            const missing = !token ? 'POSTHOG_PROJECT_TOKEN' : 'POSTHOG_HOST';
            console.warn(`${missing} variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once ${missing} is configured`);
        }
        return;
    }

    try {
        const { LoggerProvider, BatchLogRecordProcessor } = require('@opentelemetry/sdk-logs');
        const { OTLPLogExporter } = require('@opentelemetry/exporter-logs-otlp-http');
        const { resourceFromAttributes } = require('@opentelemetry/resources');

        loggerProvider = new LoggerProvider({
            resource: resourceFromAttributes({ 'service.name': SERVICE_NAME }),
            processors: [
                new BatchLogRecordProcessor(
                    new OTLPLogExporter({
                        url: `${host.replace(/\/+$/, '')}/i/v1/logs`,
                        headers: { Authorization: `Bearer ${token}` }
                    })
                )
            ]
        });
        // Logger comes from the provider we built, not the global `logs` API.
        logger = loggerProvider.getLogger('attech-web');
    } catch (e) {
        loggerProvider = null;
        logger = null;
        console.warn('[PostHog logs] OpenTelemetry log export unavailable:', e.message);
    }
}

// Fire-and-forget: queues the record for background batch delivery.
function posthogLog(severityText, body, attributes) {
    if (!logger) return;
    try {
        logger.emit({ severityText, body, attributes: attributes || {} });
    } catch (e) {
        // Logging must never affect the app's own work.
    }
}

// Flush pending records at shutdown only, with a short bounded wait.
async function shutdownPosthogLogger(timeoutMs = 3000) {
    if (!loggerProvider) return;
    const provider = loggerProvider;
    loggerProvider = null;
    logger = null;
    try {
        await Promise.race([
            provider.shutdown(),
            new Promise((resolve) => setTimeout(resolve, timeoutMs).unref())
        ]);
    } catch (e) {
        // Ignore delivery errors on shutdown.
    }
}

module.exports = { initPosthogLogger, posthogLog, shutdownPosthogLogger };

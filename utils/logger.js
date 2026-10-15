const { createLogger, format, transports } = require('winston');

const logger = createLogger({
    level: 'info',
    format: format.combine(
        format.colorize(),
        format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
        format.printf(({ timestamp, level, message, ip }) => {
            const ipInfo = ip ? `[${ip}] ` : '';
            // One log entry per line: a name or value that contains a line break must not be able to forge a second entry.
            return `${timestamp} [${level}] ${ipInfo}${String(message).replace(/[\r\n]+/g, ' ')}`;
        })
    ),
    transports: [
        new transports.Console(),
        new transports.File({ filename: 'logs/error.log', level: 'error', maxsize: 10 * 1024 * 1024, maxFiles: 5, tailable: true }),
        new transports.File({ filename: 'logs/combined.log', maxsize: 10 * 1024 * 1024, maxFiles: 5, tailable: true })
    ]
});

module.exports = logger;

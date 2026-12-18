import 'dotenv/config';

/** Imported first by the eval script: these are read when the libraries load. */
process.env.LANGFUSE_TRACING_ENVIRONMENT ??= 'eval';

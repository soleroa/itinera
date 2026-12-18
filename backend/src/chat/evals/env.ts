import 'dotenv/config';

/** Imported first by the eval script: these are read when the libraries load. */
process.env.LANGFUSE_TRACING_ENVIRONMENT ??= 'eval';
process.env.DEEPEVAL_TELEMETRY_OPT_OUT ??= '1';
process.env.DEEPEVAL_DISABLE_DOTENV ??= '1';

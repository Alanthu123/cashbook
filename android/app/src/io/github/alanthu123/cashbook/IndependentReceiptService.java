package io.github.alanthu123.cashbook;

/**
 * Same one-shot implementation, different Android service metadata. No system
 * accessibility button, so removing that button cannot turn this service off.
 * Disabled in the manifest until the owner chooses this mode with both grants off.
 */
public final class IndependentReceiptService extends ReceiptService {}

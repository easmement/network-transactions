package com.jvodev.networktransactions;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

/**
 * Shared setup for integration tests: one Spring context (cached across test classes) on a throwaway
 * SQLite file seeded with 500 + 350 sample transactions. Each test runs in a transaction that is rolled back,
 * so tests can create/update/delete freely without affecting each other.
 */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:sqlite:" + IntegrationTestBase.TEST_DB,
        "app.seed.transactions=500",
        // Spring Boot turns metric exporters off in tests; ActuatorEndpointsTest needs the Prometheus one
        "management.prometheus.metrics.export.enabled=true"
})
@AutoConfigureMockMvc
@Transactional
public abstract class IntegrationTestBase {

    static final String TEST_DB = "target/test-network-transactions.db";

    static {
        // Runs before the (cached) Spring context starts, so every test run seeds a fresh database.
        try {
            Files.createDirectories(Path.of("target"));
            Files.deleteIfExists(Path.of(TEST_DB));
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    /** Seeded rows: 20 clients; 500 regular transactions plus the 350-request simulated incident. */
    protected static final int SEEDED_CLIENTS = 20;
    protected static final int SEEDED_TRANSACTIONS = 850;

    @Autowired
    protected MockMvc mvc;
}

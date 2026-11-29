package com.jvodev.networktransactions;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import com.jvodev.networktransactions.service.DnsClientService;
import com.jvodev.networktransactions.service.NetworkTransactionService;
import com.jvodev.networktransactions.web.dto.Dtos.HourlyCount;

class NetworkTransactionsApplicationTests extends IntegrationTestBase {

    @Autowired
    DnsClientService clients;

    @Autowired
    NetworkTransactionService transactions;

    @Test
    void seedsSampleDataAndBucketsRequestsPerHour() {
        assertThat(clients.findAll()).hasSize(SEEDED_CLIENTS);
        assertThat(transactions.summary().transactionCount()).isEqualTo(SEEDED_TRANSACTIONS);

        List<HourlyCount> series = transactions.requestsPerHour(24, null);
        assertThat(series).hasSize(24);
        assertThat(series.stream().mapToLong(HourlyCount::count).sum()).isPositive();
    }

    @Test
    // No surrounding test transaction: otherwise the new context's schema-init connection stays bound to it
    // and Hibernate waits 30 s for the single pooled connection.
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    void mainStartsTheApplicationAndCreatesTheDataDirectory() throws Exception {
        // Non-web, seeding off, own DB file: exercises main() without clashing with the shared test context.
        NetworkTransactionsApplication.main(new String[] {
                "--spring.main.web-application-type=none",
                "--spring.datasource.url=jdbc:sqlite:target/test-main.db",
                "--app.seed.enabled=false"
        });
        assertThat(Files.isDirectory(Path.of("data"))).isTrue();
    }
}

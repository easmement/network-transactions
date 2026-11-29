package com.jvodev.networktransactions;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

import com.jvodev.networktransactions.service.DnsClientService;
import com.jvodev.networktransactions.service.NetworkTransactionService;
import com.jvodev.networktransactions.web.dto.Dtos.HourlyCount;

@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:sqlite:target/test-network-transactions.db",
        "spring.jpa.hibernate.ddl-auto=create-drop",
        "app.seed.transactions=500"
})
class NetworkTransactionsApplicationTests {

    @Autowired
    DnsClientService clients;

    @Autowired
    NetworkTransactionService transactions;

    @BeforeAll
    static void cleanDb() throws Exception {
        Files.createDirectories(Path.of("target"));
        Files.deleteIfExists(Path.of("target/test-network-transactions.db"));
    }

    @Test
    void seedsSampleDataAndBucketsRequestsPerHour() {
        assertThat(clients.findAll()).hasSize(20);
        assertThat(transactions.summary().transactionCount()).isEqualTo(850);

        List<HourlyCount> series = transactions.requestsPerHour(24, null);
        assertThat(series).hasSize(24);
        assertThat(series.stream().mapToLong(HourlyCount::count).sum()).isPositive();
    }
}

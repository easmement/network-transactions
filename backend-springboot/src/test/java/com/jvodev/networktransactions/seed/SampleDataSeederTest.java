package com.jvodev.networktransactions.seed;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.Arrays;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import com.jvodev.networktransactions.domain.DnsClient;
import com.jvodev.networktransactions.domain.NetworkTransaction;
import com.jvodev.networktransactions.domain.Protocol;
import com.jvodev.networktransactions.domain.TransactionStatus;
import com.jvodev.networktransactions.repository.DnsClientRepository;
import com.jvodev.networktransactions.repository.NetworkTransactionRepository;

class SampleDataSeederTest {

    /** Wednesday 2026-11-25 12:00 UTC; the 72h window reaches back into Sunday. */
    private static final LocalDateTime NOW = LocalDateTime.of(2026, 11, 25, 12, 0);
    private static final Clock CLOCK = Clock.fixed(NOW.toInstant(ZoneOffset.UTC), ZoneId.of("UTC"));

    private DnsClientRepository clientRepo;
    private NetworkTransactionRepository txRepo;

    @BeforeEach
    void setUp() {
        clientRepo = mock(DnsClientRepository.class);
        txRepo = mock(NetworkTransactionRepository.class);
    }

    @Test
    void skipsSeedingWhenDataAlreadyExists() {
        when(clientRepo.count()).thenReturn(5L);

        new SampleDataSeeder(clientRepo, txRepo, 72, 100, CLOCK).run(null);

        verify(clientRepo, never()).saveAll(any());
        verify(txRepo, never()).saveAll(any());
    }

    @Test
    @SuppressWarnings("unchecked")
    void seedsClientsAndTransactionsIntoAnEmptyDatabase() {
        when(clientRepo.count()).thenReturn(0L);

        new SampleDataSeeder(clientRepo, txRepo, 72, 2000, CLOCK).run(null);

        ArgumentCaptor<List<DnsClient>> clients = ArgumentCaptor.forClass(List.class);
        ArgumentCaptor<List<NetworkTransaction>> txs = ArgumentCaptor.forClass(List.class);
        verify(clientRepo).saveAll(clients.capture());
        verify(txRepo).saveAll(txs.capture());

        List<DnsClient> seededClients = clients.getValue();
        assertThat(seededClients).hasSize(20)
                .allSatisfy(c -> {
                    assertThat(c.getHostname()).endsWith(".orbitalforge.example");
                    assertThat(c.getCreatedAt()).isBefore(NOW.minusDays(29));
                });
        assertThat(seededClients).filteredOn(c -> !c.isActive())
                .extracting(DnsClient::getHostname)
                .containsExactly("kiosk-iris-01.lobby.orbitalforge.example");

        List<NetworkTransaction> seeded = txs.getValue();
        assertThat(seeded).hasSize(2000 + 350)
                .allSatisfy(t -> {
                    assertThat(t.getTimestamp()).isAfterOrEqualTo(NOW.minusHours(72)).isBefore(NOW);
                    assertThat(t.getDestinationHost()).endsWith(".example");
                    assertThat(t.getBytesSent()).isPositive();
                    if (t.getStatus() == TransactionStatus.TIMEOUT) {
                        assertThat(t.getLatencyMs()).isBetween(5000, 30000);
                    }
                    if (t.getStatus() != TransactionStatus.SUCCESS && t.getProtocol() == Protocol.DNS) {
                        assertThat(t.getBytesReceived()).isZero();
                    }
                });

        Set<Protocol> protocols = seeded.stream().map(NetworkTransaction::getProtocol).collect(Collectors.toSet());
        assertThat(protocols).containsExactlyInAnyOrderElementsOf(Arrays.asList(Protocol.values()));
        Set<TransactionStatus> statuses = seeded.stream().map(NetworkTransaction::getStatus).collect(Collectors.toSet());
        assertThat(statuses).containsExactlyInAnyOrderElementsOf(Arrays.asList(TransactionStatus.values()));

        // the simulated incident: 350 DNS requests inside one hour, 30 hours ago
        LocalDateTime incident = NOW.minusHours(30);
        long incidentDns = seeded.stream()
                .filter(t -> t.getProtocol() == Protocol.DNS)
                .filter(t -> !t.getTimestamp().isBefore(incident) && t.getTimestamp().isBefore(incident.plusHours(1)))
                .count();
        assertThat(incidentDns).isGreaterThanOrEqualTo(350);
    }

    @Test
    void trafficFollowsBusinessHoursOnWeekdays() {
        LocalDateTime wednesday = LocalDateTime.of(2026, 11, 25, 0, 0);
        assertThat(SampleDataSeeder.trafficWeight(wednesday.withHour(3))).isCloseTo(0.15, within(1e-9));
        assertThat(SampleDataSeeder.trafficWeight(wednesday.withHour(14))).isCloseTo(1.0, within(1e-9));
        assertThat(SampleDataSeeder.trafficWeight(wednesday.withHour(23))).isCloseTo(0.15, within(1e-9));
    }

    @Test
    void weekendTrafficIsReduced() {
        LocalDateTime saturday = LocalDateTime.of(2026, 11, 28, 14, 0);
        LocalDateTime sunday = LocalDateTime.of(2026, 11, 29, 14, 0);
        assertThat(SampleDataSeeder.trafficWeight(saturday)).isCloseTo(0.4, within(1e-9));
        assertThat(SampleDataSeeder.trafficWeight(sunday)).isCloseTo(0.4, within(1e-9));
    }
}

package com.jvodev.networktransactions.domain;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDateTime;

import org.junit.jupiter.api.Test;

class EntityAccessorsTest {

    private static final LocalDateTime TS = LocalDateTime.of(2026, 11, 29, 9, 30);

    @Test
    void dnsClientRoundTripsAllFields() {
        DnsClient c = new DnsClient();
        assertThat(c.isActive()).isTrue(); // default

        c.setId(7L);
        c.setHostname("ws-test-007.lab.orbitalforge.example");
        c.setIpAddress("10.99.0.7");
        c.setDepartment("QA");
        c.setLocation("Lab");
        c.setActive(false);
        c.setCreatedAt(TS);

        assertThat(c.getId()).isEqualTo(7L);
        assertThat(c.getHostname()).isEqualTo("ws-test-007.lab.orbitalforge.example");
        assertThat(c.getIpAddress()).isEqualTo("10.99.0.7");
        assertThat(c.getDepartment()).isEqualTo("QA");
        assertThat(c.getLocation()).isEqualTo("Lab");
        assertThat(c.isActive()).isFalse();
        assertThat(c.getCreatedAt()).isEqualTo(TS);
    }

    @Test
    void networkTransactionRoundTripsAllFields() {
        DnsClient client = new DnsClient();
        NetworkTransaction t = new NetworkTransaction();

        t.setId(42L);
        t.setClient(client);
        t.setTimestamp(TS);
        t.setProtocol(Protocol.LDAP);
        t.setDestinationHost("ldap.corp.orbitalforge.example");
        t.setDestinationIp("10.10.0.5");
        t.setDestinationPort(389);
        t.setBytesSent(120L);
        t.setBytesReceived(4096L);
        t.setLatencyMs(15);
        t.setStatus(TransactionStatus.REFUSED);

        assertThat(t.getId()).isEqualTo(42L);
        assertThat(t.getClient()).isSameAs(client);
        assertThat(t.getTimestamp()).isEqualTo(TS);
        assertThat(t.getProtocol()).isEqualTo(Protocol.LDAP);
        assertThat(t.getDestinationHost()).isEqualTo("ldap.corp.orbitalforge.example");
        assertThat(t.getDestinationIp()).isEqualTo("10.10.0.5");
        assertThat(t.getDestinationPort()).isEqualTo(389);
        assertThat(t.getBytesSent()).isEqualTo(120L);
        assertThat(t.getBytesReceived()).isEqualTo(4096L);
        assertThat(t.getLatencyMs()).isEqualTo(15);
        assertThat(t.getStatus()).isEqualTo(TransactionStatus.REFUSED);
    }
}

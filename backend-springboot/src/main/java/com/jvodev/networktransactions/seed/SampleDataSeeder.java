package com.jvodev.networktransactions.seed;

import java.time.Clock;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Random;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import com.jvodev.networktransactions.domain.DnsClient;
import com.jvodev.networktransactions.domain.NetworkTransaction;
import com.jvodev.networktransactions.domain.Protocol;
import com.jvodev.networktransactions.domain.TransactionStatus;
import com.jvodev.networktransactions.repository.DnsClientRepository;
import com.jvodev.networktransactions.repository.NetworkTransactionRepository;

/**
 * Populates an empty database with fictitious DNS clients and network transactions spread over the last
 * {@code app.seed.hours} hours (with a business-hours traffic curve and one simulated DNS-timeout incident).
 * All hostnames use the reserved {@code .example} TLD (RFC 2606). Delete {@code data/network-transactions.db}
 * to re-seed.
 */
@Component
@ConditionalOnProperty(name = "app.seed.enabled", havingValue = "true", matchIfMissing = true)
public class SampleDataSeeder implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(SampleDataSeeder.class);

    private static final String ENGINEERING = "Engineering";
    private static final String PLATFORM = "Platform";
    private static final String SUPPORT = "Support";
    private static final String HQ_FLOOR_2 = "HQ Floor 2";
    private static final String REMOTE_VPN = "Remote VPN";
    private static final String DATA_CENTER_1 = "Data Center 1";

    private record ClientSpec(String hostname, String ip, String department, String location) {
    }

    private record Destination(String host, String ip, Protocol protocol, int port, int baseLatency) {
    }

    private static final List<ClientSpec> CLIENTS = List.of(
            new ClientSpec("ws-atlas-014.hq.orbitalforge.example", "10.20.1.14", ENGINEERING, "HQ Floor 3"),
            new ClientSpec("ws-atlas-022.hq.orbitalforge.example", "10.20.1.22", ENGINEERING, "HQ Floor 3"),
            new ClientSpec("ws-borealis-031.hq.orbitalforge.example", "10.20.2.31", "Finance", HQ_FLOOR_2),
            new ClientSpec("ws-borealis-047.hq.orbitalforge.example", "10.20.2.47", "Finance", HQ_FLOOR_2),
            new ClientSpec("lt-cobalt-105.remote.orbitalforge.example", "10.88.4.105", "Sales", REMOTE_VPN),
            new ClientSpec("lt-cobalt-118.remote.orbitalforge.example", "10.88.4.118", "Sales", REMOTE_VPN),
            new ClientSpec("lt-dune-203.remote.orbitalforge.example", "10.88.5.203", "Marketing", REMOTE_VPN),
            new ClientSpec("srv-ember-app01.dc1.orbitalforge.example", "10.10.0.11", PLATFORM, DATA_CENTER_1),
            new ClientSpec("srv-ember-app02.dc1.orbitalforge.example", "10.10.0.12", PLATFORM, DATA_CENTER_1),
            new ClientSpec("srv-fjord-db01.dc1.orbitalforge.example", "10.10.0.21", PLATFORM, DATA_CENTER_1),
            new ClientSpec("srv-glacier-etl01.dc2.orbitalforge.example", "10.11.0.31", "Data", "Data Center 2"),
            new ClientSpec("srv-harbor-mail01.dc2.orbitalforge.example", "10.11.0.25", "IT Ops", "Data Center 2"),
            new ClientSpec("kiosk-iris-01.lobby.orbitalforge.example", "10.30.9.1", "Facilities", "HQ Lobby"),
            new ClientSpec("cam-jade-07.security.orbitalforge.example", "10.40.7.7", "Security", "HQ Perimeter"),
            new ClientSpec("prn-kestrel-02.hq.orbitalforge.example", "10.20.3.2", "IT Ops", "HQ Floor 1"),
            new ClientSpec("ws-lumen-009.branch-east.orbitalforge.example", "10.50.1.9", SUPPORT, "Branch East"),
            new ClientSpec("ws-lumen-016.branch-east.orbitalforge.example", "10.50.1.16", SUPPORT, "Branch East"),
            new ClientSpec("ws-mistral-004.branch-west.orbitalforge.example", "10.60.1.4", SUPPORT, "Branch West"),
            new ClientSpec("iot-nimbus-therm12.hq.orbitalforge.example", "10.70.0.12", "Facilities", HQ_FLOOR_2),
            new ClientSpec("ci-onyx-runner03.dc1.orbitalforge.example", "10.10.2.3", ENGINEERING, DATA_CENTER_1));

    private static final List<Destination> DESTINATIONS = List.of(
            new Destination("api.cloudnimbus.example", "203.0.113.10", Protocol.HTTPS, 443, 80),
            new Destination("cdn.pixelharbor.example", "203.0.113.45", Protocol.HTTPS, 443, 35),
            new Destination("auth.keystonesso.example", "198.51.100.20", Protocol.HTTPS, 443, 60),
            new Destination("updates.patchwerk.example", "198.51.100.77", Protocol.HTTP, 80, 120),
            new Destination("ns1.resolvr.example", "192.0.2.53", Protocol.DNS, 53, 8),
            new Destination("ns2.resolvr.example", "192.0.2.54", Protocol.DNS, 53, 9),
            new Destination("mail.quillpost.example", "198.51.100.25", Protocol.SMTP, 587, 140),
            new Destination("time.tickwell.example", "192.0.2.123", Protocol.NTP, 123, 12),
            new Destination("ldap.corp.orbitalforge.example", "10.10.0.5", Protocol.LDAP, 389, 15),
            new Destination("git.codequarry.example", "203.0.113.88", Protocol.SSH, 22, 55),
            new Destination("metrics.telemetrix.example", "203.0.113.120", Protocol.HTTPS, 443, 45),
            new Destination("files.vaultbox.example", "198.51.100.140", Protocol.HTTPS, 443, 150));

    private final DnsClientRepository clientRepo;
    private final NetworkTransactionRepository txRepo;
    private final int hours;
    private final int transactionCount;
    private final Clock clock;
    private final Random random = new Random(42); // deterministic sample data

    public SampleDataSeeder(DnsClientRepository clientRepo, NetworkTransactionRepository txRepo,
                            @Value("${app.seed.hours:72}") int hours,
                            @Value("${app.seed.transactions:6000}") int transactionCount,
                            Clock clock) {
        this.clientRepo = clientRepo;
        this.txRepo = txRepo;
        this.hours = hours;
        this.transactionCount = transactionCount;
        this.clock = clock;
    }

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        if (clientRepo.count() > 0) {
            log.info("Database already contains data; skipping sample-data seeding.");
            return;
        }

        LocalDateTime now = LocalDateTime.now(clock);
        List<DnsClient> clients = new ArrayList<>();
        for (ClientSpec spec : CLIENTS) {
            DnsClient c = new DnsClient();
            c.setHostname(spec.hostname());
            c.setIpAddress(spec.ip());
            c.setDepartment(spec.department());
            c.setLocation(spec.location());
            c.setActive(!spec.hostname().startsWith("kiosk"));
            c.setCreatedAt(now.minusDays(30L + random.nextInt(300)));
            clients.add(c);
        }
        clientRepo.saveAll(clients);

        List<NetworkTransaction> txs = new ArrayList<>(transactionCount + 400);
        LocalDateTime start = now.minusHours(hours);
        long spanSeconds = hours * 3600L;

        while (txs.size() < transactionCount) {
            LocalDateTime ts = start.plusSeconds(random.nextLong(spanSeconds));
            // rejection sampling against a diurnal traffic curve
            if (random.nextDouble() > trafficWeight(ts)) {
                continue;
            }
            DnsClient client = clients.get(random.nextInt(clients.size()));
            Destination dest = DESTINATIONS.get(random.nextInt(DESTINATIONS.size()));
            txs.add(build(client, dest, ts, randomStatus(0.93)));
        }

        // Simulated incident ~30h ago: a burst of DNS lookups with many timeouts
        LocalDateTime incident = now.minusHours(30).truncatedTo(ChronoUnit.HOURS);
        List<Destination> dns = DESTINATIONS.stream().filter(d -> d.protocol() == Protocol.DNS).toList();
        for (int i = 0; i < 350; i++) {
            LocalDateTime ts = incident.plusSeconds(random.nextInt(3600));
            DnsClient client = clients.get(random.nextInt(clients.size()));
            txs.add(build(client, dns.get(random.nextInt(dns.size())), ts, randomStatus(0.45)));
        }

        txRepo.saveAll(txs);
        log.info("Seeded {} DNS clients and {} network transactions over the last {} hours.",
                clients.size(), txs.size(), hours);
    }

    /** 0.15 overnight, rising to 1.0 around 14:00 on weekdays; weekends at 40%. */
    private static double trafficWeight(LocalDateTime ts) {
        double hour = ts.getHour() + ts.getMinute() / 60.0;
        double business = (hour >= 7 && hour <= 21) ? Math.sin(Math.PI * (hour - 7) / 14) : 0;
        double weight = 0.15 + 0.85 * business;
        return switch (ts.getDayOfWeek()) {
            case SATURDAY, SUNDAY -> weight * 0.4;
            default -> weight;
        };
    }

    private TransactionStatus randomStatus(double successRate) {
        if (random.nextDouble() < successRate) {
            return TransactionStatus.SUCCESS;
        }
        TransactionStatus[] failures = {TransactionStatus.TIMEOUT, TransactionStatus.TIMEOUT,
                TransactionStatus.REFUSED, TransactionStatus.RESET, TransactionStatus.ERROR};
        return failures[random.nextInt(failures.length)];
    }

    private NetworkTransaction build(DnsClient client, Destination dest, LocalDateTime ts, TransactionStatus status) {
        NetworkTransaction t = new NetworkTransaction();
        t.setClient(client);
        t.setTimestamp(ts.truncatedTo(ChronoUnit.MILLIS));
        t.setProtocol(dest.protocol());
        t.setDestinationHost(dest.host());
        t.setDestinationIp(dest.ip());
        t.setDestinationPort(dest.port());
        t.setStatus(status);

        boolean ok = status == TransactionStatus.SUCCESS;
        int jitter = (int) Math.abs(random.nextGaussian() * dest.baseLatency() * 0.4);
        t.setLatencyMs(status == TransactionStatus.TIMEOUT ? 5000 + random.nextInt(25000) : dest.baseLatency() + jitter);

        long sent;
        long received;
        switch (dest.protocol()) {
            case DNS, NTP -> {
                sent = 40L + random.nextInt(60);
                received = ok ? 60L + random.nextInt(450) : 0L;
            }
            case SMTP -> {
                sent = 2_000L + random.nextInt(250_000);
                received = 300L + random.nextInt(700);
            }
            case SSH -> {
                sent = 1_000L + random.nextInt(40_000);
                received = 5_000L + random.nextInt(2_000_000);
            }
            default -> {
                sent = 300L + random.nextInt(4_000);
                int maxDownload = dest.host().startsWith("files") ? 50_000_000 : 800_000;
                received = ok ? 1_000L + random.nextInt(maxDownload) : 0L;
            }
        }
        t.setBytesSent(sent);
        t.setBytesReceived(received);
        return t;
    }
}

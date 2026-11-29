package com.jvodev.networktransactions;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication
public class NetworkTransactionsApplication {

    public static void main(String[] args) throws IOException {
        // sqlite-jdbc creates the DB file but not its parent directory
        Files.createDirectories(Path.of("data"));
        SpringApplication.run(NetworkTransactionsApplication.class, args);
    }
}
